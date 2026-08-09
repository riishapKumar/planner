import { describe, it, expect } from 'vitest';
import { buildTeamsScheduleUrl, toOffsetISO, resolveAttendeeEmails } from './teamsDeepLink';

const params = (url) => Object.fromEntries(new URL(url).searchParams);
// Raw query string, so we can assert on the ENCODING itself rather than the
// decoded value — URLSearchParams would happily decode '+' back into a space
// and hide the exact bug Teams rejects.
const rawQuery = (url) => url.split('?')[1];

describe('buildTeamsScheduleUrl', () => {
  const base = { subject: 'Design review', start: '2026-08-12T14:00', durationMinutes: 30 };

  it('points at the Teams new-meeting deep link', () => {
    expect(buildTeamsScheduleUrl(base)).toMatch(/^https:\/\/teams\.microsoft\.com\/l\/meeting\/new\?/);
  });

  // Microsoft's docs are explicit: '?subject=test%20subject' is good,
  // '?subject=test+subject' is bad. URLSearchParams emits '+', so this test is
  // the guard against anyone "simplifying" the builder later.
  it('encodes spaces as %20 and NEVER as +', () => {
    const q = rawQuery(buildTeamsScheduleUrl(base));
    expect(q).toContain('Design%20review');
    expect(q).not.toContain('+');
  });

  it('encodes a subject full of URL-significant characters', () => {
    const url = buildTeamsScheduleUrl({ ...base, subject: 'Q3 R&D #2 = go?' });
    expect(rawQuery(url)).not.toContain('+');
    expect(params(url).subject).toBe('Q3 R&D #2 = go?');
  });

  it('survives emoji in the subject', () => {
    const url = buildTeamsScheduleUrl({ ...base, subject: 'Launch 🚀' });
    expect(params(url).subject).toBe('Launch 🚀');
  });

  it('emits startTime with a UTC offset (long ISO 8601)', () => {
    expect(params(buildTeamsScheduleUrl(base)).startTime).toMatch(/^2026-08-12T14:00:00[+-]\d{2}:\d{2}$/);
  });

  it('derives endTime from the duration', () => {
    const { startTime, endTime } = params(buildTeamsScheduleUrl({ ...base, durationMinutes: 45 }));
    expect(startTime).toMatch(/T14:00:00/);
    expect(endTime).toMatch(/T14:45:00/);
  });

  it('rolls endTime past midnight correctly', () => {
    const { endTime } = params(buildTeamsScheduleUrl({ ...base, start: '2026-08-12T23:30', durationMinutes: 60 }));
    expect(endTime).toMatch(/^2026-08-13T00:30:00/);
  });

  it('joins attendees with commas', () => {
    const url = buildTeamsScheduleUrl({ ...base, attendeeEmails: ['a@x.com', 'b@x.com'] });
    expect(params(url).attendees).toBe('a@x.com,b@x.com');
  });

  it('omits the attendees param entirely when there are none', () => {
    expect(rawQuery(buildTeamsScheduleUrl(base))).not.toContain('attendees=');
  });

  it('drops empty attendee entries', () => {
    const url = buildTeamsScheduleUrl({ ...base, attendeeEmails: ['a@x.com', '', null] });
    expect(params(url).attendees).toBe('a@x.com');
  });

  it('includes content when supplied and omits it otherwise', () => {
    expect(params(buildTeamsScheduleUrl({ ...base, content: 'Agenda: ship it' })).content).toBe('Agenda: ship it');
    expect(rawQuery(buildTeamsScheduleUrl(base))).not.toContain('content=');
  });

  it('defaults to a 30 minute duration', () => {
    const { startTime, endTime } = params(buildTeamsScheduleUrl({ subject: 'x', start: '2026-08-12T09:00' }));
    expect(startTime).toMatch(/T09:00:00/);
    expect(endTime).toMatch(/T09:30:00/);
  });

  it('returns null without a start time', () => {
    expect(buildTeamsScheduleUrl({ subject: 'x' })).toBeNull();
    expect(buildTeamsScheduleUrl()).toBeNull();
  });

  it('returns null for an unparseable start', () => {
    expect(buildTeamsScheduleUrl({ subject: 'x', start: 'not-a-date' })).toBeNull();
  });
});

describe('toOffsetISO', () => {
  it('formats local wall time with an offset, never as UTC Z', () => {
    const out = toOffsetISO(new Date(2026, 7, 12, 14, 0, 0));
    expect(out).toMatch(/^2026-08-12T14:00:00[+-]\d{2}:\d{2}$/);
    expect(out).not.toContain('Z');
  });
});

describe('resolveAttendeeEmails', () => {
  const members = {
    m1: { id: 'm1', name: 'Alex', email: 'alex@x.com' },
    m2: { id: 'm2', name: 'Jordan' },              // no email on file
    m3: { id: 'm3', name: 'Sam', email: 'sam@x.com' },
  };

  it('returns emails for members that have one', () => {
    expect(resolveAttendeeEmails(['m1', 'm3'], members).emails).toEqual(['alex@x.com', 'sam@x.com']);
  });

  it('reports members missing an email instead of inviting them', () => {
    const { emails, missing } = resolveAttendeeEmails(['m1', 'm2'], members);
    expect(emails).toEqual(['alex@x.com']);
    expect(missing).toEqual(['Jordan']);
  });

  it('ignores ids that are not members', () => {
    const { emails, missing } = resolveAttendeeEmails(['ghost'], members);
    expect(emails).toEqual([]);
    expect(missing).toEqual([]);
  });

  it('handles an empty/absent attendee list', () => {
    expect(resolveAttendeeEmails([], members)).toEqual({ emails: [], missing: [] });
    expect(resolveAttendeeEmails(undefined, members)).toEqual({ emails: [], missing: [] });
  });
});
