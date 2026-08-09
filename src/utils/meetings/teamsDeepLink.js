import { addMinutes, format, parseISO } from 'date-fns';

const TEAMS_SCHEDULE_BASE = 'https://teams.microsoft.com/l/meeting/new';

// Teams wants long ISO 8601 *with* the UTC offset (2026-08-12T14:00:00-04:00).
// Meetings are stored as local wall time ('yyyy-MM-ddTHH:mm'), so this is the
// one boundary where we resolve an offset — everything upstream stays local.
export function toOffsetISO(date) {
  return format(date, "yyyy-MM-dd'T'HH:mm:ssxxx");
}

// encodeURIComponent gives %20 for spaces; URLSearchParams would give '+',
// which Teams explicitly rejects. Never swap this for URLSearchParams.
function encodeParams(params) {
  return Object.entries(params)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
}

// Builds the Teams "new meeting" deep link. Opening it lands the user in Teams'
// own scheduling dialog, pre-filled — they press Send there. Teams does not
// support a location parameter, so there is deliberately no location field.
export function buildTeamsScheduleUrl({ subject, start, durationMinutes = 30, attendeeEmails = [], content } = {}) {
  if (!start) return null;
  const startDate = typeof start === 'string' ? parseISO(start) : start;
  if (Number.isNaN(startDate?.getTime?.())) return null;

  const query = encodeParams({
    subject,
    startTime: toOffsetISO(startDate),
    endTime: toOffsetISO(addMinutes(startDate, durationMinutes)),
    content,
    attendees: attendeeEmails.filter(Boolean).join(','),
  });
  return `${TEAMS_SCHEDULE_BASE}?${query}`;
}

// Attendees must be Entra UserPrincipalNames (email addresses). Members without
// an email simply can't be invited via the deep link — the caller surfaces that
// rather than silently sending a broken invite.
export function resolveAttendeeEmails(attendeeIds = [], members = {}) {
  const emails = [];
  const missing = [];
  for (const id of attendeeIds) {
    const member = members[id];
    if (!member) continue;
    if (member.email) emails.push(member.email);
    else missing.push(member.name);
  }
  return { emails, missing };
}
