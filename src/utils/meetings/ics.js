import { getMeetingInterval } from './interval.js';

// RFC 5545 calendar file. This is the fallback that cannot break: it depends on
// no vendor routing at all and imports into Outlook (desktop and web), Google
// Calendar and Apple Calendar.

// TEXT values must escape backslash, semicolon, comma and newline.
function escapeText(value = '') {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// Content lines are limited to 75 octets; continuations start with one space.
function foldLine(line) {
  const encoder = new TextEncoder();
  const parts = [];
  let current = '';
  let octets = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (octets + size > 75) {
      parts.push(current);
      current = ' ';
      octets = 1;
    }
    current += character;
    octets += size;
  }
  parts.push(current);
  return parts.join('\r\n');
}

// Unlike the in-app surfaces, an .ics file travels to other people and other
// zones, so instants are written in UTC — the one place that conversion is
// correct rather than a bug.
function toUtcStamp(date) {
  // The Date already represents the intended instant. Applying its offset and
  // then formatting locally shifts it twice outside UTC.
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcsContent({ id, subject, start, durationMinutes = 30, attendeeEmails = [], content, joinUrl } = {}) {
  const interval = getMeetingInterval({ start, durationMinutes });
  if (!interval) return null;
  const { startDate, endDate } = interval;

  const description = [content, joinUrl].filter(Boolean).join('\n\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Planner//Meeting//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${id || 'meeting'}@planner.local`,
    `DTSTAMP:${toUtcStamp(new Date())}`,
    `DTSTART:${toUtcStamp(startDate)}`,
    `DTEND:${toUtcStamp(endDate)}`,
    `SUMMARY:${escapeText(subject || 'Meeting')}`,
    ...(description ? [`DESCRIPTION:${escapeText(description)}`] : []),
    ...(joinUrl ? [`LOCATION:${escapeText(joinUrl)}`, `URL:${escapeText(joinUrl)}`] : []),
    ...attendeeEmails.filter(Boolean).map(e => `ATTENDEE;RSVP=TRUE:mailto:${e}`),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n');
}

// Mirrors downloadBackup() in src/utils/backup.js.
export function downloadIcs(meeting) {
  const content = buildIcsContent(meeting);
  if (!content) return false;
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(meeting.subject || 'meeting').replace(/[^\w-]+/g, '-').slice(0, 40)}.ics`;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}
