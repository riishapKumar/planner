import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildIcsContent, downloadIcs } from './ics';

const base = { id: 'mtg1', subject: 'Design review', start: '2026-08-12T14:00', durationMinutes: 30 };
const lines = (ics) => ics.split('\r\n');
const field = (ics, key) => lines(ics).find(l => l.startsWith(key + ':'))?.slice(key.length + 1);

describe('buildIcsContent', () => {
  it('emits a well-formed VCALENDAR/VEVENT envelope', () => {
    const l = lines(buildIcsContent(base));
    expect(l[0]).toBe('BEGIN:VCALENDAR');
    expect(l).toContain('VERSION:2.0');
    expect(l).toContain('BEGIN:VEVENT');
    expect(l).toContain('END:VEVENT');
    expect(l.at(-1)).toBe('END:VCALENDAR');
  });

  // RFC 5545 requires CRLF; Outlook and Google are strict about it.
  it('uses CRLF line endings', () => {
    const ics = buildIcsContent(base);
    expect(ics).toContain('\r\n');
    expect(ics.split('\r\n').some(l => l.includes('\n'))).toBe(false);
  });

  it('carries the required UID and DTSTAMP', () => {
    const ics = buildIcsContent(base);
    expect(field(ics, 'UID')).toBe('mtg1@planner.local');
    expect(field(ics, 'DTSTAMP')).toMatch(/^\d{8}T\d{6}Z$/);
  });

  // An .ics travels to other people in other zones, so instants are UTC here —
  // unlike the in-app surfaces which stay local.
  it('writes DTSTART/DTEND as UTC instants', () => {
    const ics = buildIcsContent(base);
    expect(field(ics, 'DTSTART')).toMatch(/^\d{8}T\d{6}Z$/);
    expect(field(ics, 'DTEND')).toMatch(/^\d{8}T\d{6}Z$/);
  });

  it.each([
    ['America/Los_Angeles', '2028-02-29T09:00', '20280229T170000Z'],
    ['America/Los_Angeles', '2028-08-12T14:00', '20280812T210000Z'],
    ['Asia/Kolkata', '2028-02-29T09:00', '20280229T033000Z'],
  ])('keeps the actual meeting instant in %s at %s', (zone, start, expected) => {
    // Separate TZ-scoped processes also exercise non-UTC behavior on UTC CI
    // without changing the timezone of concurrent tests or the developer shell.
    const moduleUrl = pathToFileURL(resolve('src/utils/meetings/ics.js')).href;
    const script = `import { buildIcsContent } from ${JSON.stringify(moduleUrl)}; process.stdout.write(buildIcsContent(${JSON.stringify({ ...base, start })}));`;
    const calendar = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, TZ: zone }, windowsHide: true });
    expect(field(calendar, 'DTSTART')).toBe(expected);
  });

  it('separates DTSTART and DTEND by the duration', () => {
    const toMs = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15));
    const ics = buildIcsContent({ ...base, durationMinutes: 45 });
    expect(toMs(field(ics, 'DTEND')) - toMs(field(ics, 'DTSTART'))).toBe(45 * 60 * 1000);
  });

  it('escapes commas, semicolons and backslashes in text', () => {
    const ics = buildIcsContent({ ...base, subject: 'Plan A, B; C\\D' });
    expect(field(ics, 'SUMMARY')).toBe('Plan A\\, B\\; C\\\\D');
  });

  it('escapes newlines in the description as \\n', () => {
    const ics = buildIcsContent({ ...base, content: 'line one\nline two' });
    expect(lines(ics).find(l => l.startsWith('DESCRIPTION:'))).toContain('line one\\nline two');
  });

  it('folds content lines longer than 75 octets', () => {
    const ics = buildIcsContent({ ...base, subject: 'x'.repeat(200) });
    expect(lines(ics).every(l => l.length <= 75)).toBe(true);
  });

  it('folds by UTF-8 octets without splitting an emoji or changing the subject', () => {
    const subject = '😀'.repeat(60) + ' — 計画の確認';
    const ics = buildIcsContent({ ...base, subject });
    expect(lines(ics).every(line => new TextEncoder().encode(line).length <= 75)).toBe(true);
    const unfolded = ics.replace(/\r\n[ \t]/g, '');
    expect(field(unfolded, 'SUMMARY')).toBe(subject);
  });

  it('adds LOCATION and URL when a join link exists, omits them otherwise', () => {
    const withUrl = buildIcsContent({ ...base, joinUrl: 'https://teams.microsoft.com/l/meetup-join/x' });
    expect(field(withUrl, 'LOCATION')).toContain('meetup-join');
    expect(field(withUrl, 'URL')).toContain('meetup-join');
    expect(buildIcsContent(base)).not.toContain('LOCATION:');
  });

  it('lists attendees as mailto entries', () => {
    const ics = buildIcsContent({ ...base, attendeeEmails: ['a@x.com', 'b@x.com'] });
    expect(ics).toContain('ATTENDEE;RSVP=TRUE:mailto:a@x.com');
    expect(ics).toContain('ATTENDEE;RSVP=TRUE:mailto:b@x.com');
  });

  it('falls back to a default summary', () => {
    expect(field(buildIcsContent({ ...base, subject: '' }), 'SUMMARY')).toBe('Meeting');
  });

  it('returns null without a usable start', () => {
    expect(buildIcsContent({ subject: 'x' })).toBeNull();
    expect(buildIcsContent({ subject: 'x', start: 'nope' })).toBeNull();
  });

  it.each([{}, 42, new Date(NaN)])('refuses a non-date start without throwing: %j', start => {
    expect(buildIcsContent({ ...base, start })).toBeNull();
  });

  it.each([1e308, Infinity, NaN, 0, -30])('refuses an unusable duration without throwing: %s', durationMinutes => {
    expect(buildIcsContent({ ...base, durationMinutes })).toBeNull();
  });
});

describe('downloadIcs', () => {
  let created, clicked, downloadName, origCreate, origRevoke, origDownload;

  beforeEach(() => {
    created = []; clicked = 0; downloadName = null;
    origCreate = URL.createObjectURL;
    origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(blob => { created.push(blob); return 'blob:mock'; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { clicked += 1; });
    origDownload = Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, 'download');
    Object.defineProperty(HTMLAnchorElement.prototype, 'download', {
      configurable: true, set(v) { downloadName = v; }, get() { return downloadName; },
    });
  });

  afterEach(() => {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    if (origDownload) Object.defineProperty(HTMLAnchorElement.prototype, 'download', origDownload);
    vi.restoreAllMocks();
  });

  it('downloads a calendar file and revokes the object URL', () => {
    expect(downloadIcs(base)).toBe(true);
    expect(clicked).toBe(1);
    expect(created[0].type).toBe('text/calendar;charset=utf-8');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock');
  });

  it('names the file after the subject, sanitized', () => {
    downloadIcs({ ...base, subject: 'Design review: Q3/Q4!' });
    expect(downloadName).toMatch(/^[\w-]+\.ics$/);
  });

  it('does nothing when the meeting has no start', () => {
    expect(downloadIcs({ subject: 'x' })).toBe(false);
    expect(clicked).toBe(0);
  });
});
