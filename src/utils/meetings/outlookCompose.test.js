import { describe, it, expect } from 'vitest';
import { buildOutlookComposeUrl, toLocalDateTime } from './outlookCompose';
import { resolveAttendeeEmails } from './attendees';

const params = (url) => Object.fromEntries(new URL(url).searchParams);
const rawQuery = (url) => url.split('?')[1];

describe('buildOutlookComposeUrl', () => {
  const base = { subject: 'Design review', start: '2026-08-12T14:00', durationMinutes: 30 };

  // Regression guard: the Teams `/l/meeting/new` route was retired with the
  // classic Teams web shell and serves an error page. Never point here again.
  it('targets Outlook compose, NOT the retired Teams deep link', () => {
    const url = buildOutlookComposeUrl(base);
    expect(url).toMatch(/^https:\/\/outlook\.office\.com\/calendar\/deeplink\/compose\?/);
    expect(url).not.toContain('teams.microsoft.com');
    expect(url).not.toContain('teams.cloud.microsoft');
    expect(url).not.toContain('/l/meeting/new');
  });

  it('sets the compose path and addevent action', () => {
    const p = params(buildOutlookComposeUrl(base));
    expect(p.path).toBe('/calendar/action/compose');
    expect(p.rru).toBe('addevent');
  });

  it('requests an online meeting so it lands as a Teams meeting', () => {
    expect(params(buildOutlookComposeUrl(base)).online).toBe('1');
  });

  it('encodes spaces as %20 and never as +', () => {
    const q = rawQuery(buildOutlookComposeUrl(base));
    expect(q).toContain('Design%20review');
    expect(q).not.toContain('+');
  });

  it('keeps start/end as LOCAL wall time with no Z or offset', () => {
    const { startdt, enddt } = params(buildOutlookComposeUrl(base));
    expect(startdt).toBe('2026-08-12T14:00:00');
    expect(enddt).toBe('2026-08-12T14:30:00');
    expect(startdt).not.toContain('Z');
  });

  it('derives the end time from the duration and rolls past midnight', () => {
    expect(params(buildOutlookComposeUrl({ ...base, durationMinutes: 45 })).enddt).toBe('2026-08-12T14:45:00');
    expect(params(buildOutlookComposeUrl({ ...base, start: '2026-08-12T23:30', durationMinutes: 60 })).enddt)
      .toBe('2026-08-13T00:30:00');
  });

  it('joins attendees into `to` and omits it when empty', () => {
    expect(params(buildOutlookComposeUrl({ ...base, attendeeEmails: ['a@x.com', 'b@x.com'] })).to).toBe('a@x.com,b@x.com');
    expect(rawQuery(buildOutlookComposeUrl(base))).not.toContain('to=');
  });

  it('round-trips URL-significant characters and emoji in the subject', () => {
    expect(params(buildOutlookComposeUrl({ ...base, subject: 'Q3 R&D #2 = go?' })).subject).toBe('Q3 R&D #2 = go?');
    expect(params(buildOutlookComposeUrl({ ...base, subject: 'Launch 🚀' })).subject).toBe('Launch 🚀');
  });

  it('defaults to 30 minutes', () => {
    expect(params(buildOutlookComposeUrl({ subject: 'x', start: '2026-08-12T09:00' })).enddt).toBe('2026-08-12T09:30:00');
  });

  it('returns null without a usable start', () => {
    expect(buildOutlookComposeUrl({ subject: 'x' })).toBeNull();
    expect(buildOutlookComposeUrl({ subject: 'x', start: 'nope' })).toBeNull();
    expect(buildOutlookComposeUrl()).toBeNull();
  });

  it.each([{}, 42, new Date(NaN)])('refuses a non-date start without throwing: %j', start => {
    expect(buildOutlookComposeUrl({ ...base, start })).toBeNull();
  });

  it.each([1e308, Infinity, NaN, 0, -30])('refuses an unusable duration without throwing: %s', durationMinutes => {
    expect(buildOutlookComposeUrl({ ...base, durationMinutes })).toBeNull();
  });
});

describe('toLocalDateTime', () => {
  it('formats without a timezone marker (Outlook reads it as local)', () => {
    const out = toLocalDateTime(new Date(2026, 7, 12, 14, 5, 0));
    expect(out).toBe('2026-08-12T14:05:00');
    expect(out).not.toMatch(/[Z+]/);
  });
});

describe('resolveAttendeeEmails', () => {
  const members = {
    m1: { id: 'm1', name: 'Alex', email: 'alex@x.com' },
    m2: { id: 'm2', name: 'Jordan' },
    m3: { id: 'm3', name: 'Sam', email: 'sam@x.com' },
  };

  it('returns emails for members that have one', () => {
    expect(resolveAttendeeEmails(['m1', 'm3'], members).emails).toEqual(['alex@x.com', 'sam@x.com']);
  });

  it('reports members missing an email instead of inviting them', () => {
    expect(resolveAttendeeEmails(['m1', 'm2'], members)).toEqual({ emails: ['alex@x.com'], missing: ['Jordan'] });
  });

  it('ignores unknown ids and empty input', () => {
    expect(resolveAttendeeEmails(['ghost'], members)).toEqual({ emails: [], missing: [] });
    expect(resolveAttendeeEmails(undefined, members)).toEqual({ emails: [], missing: [] });
  });
});
