import { addMinutes, format, parseISO } from 'date-fns';

// Outlook Web's event composer. This replaced the Teams `/l/meeting/new` deep
// link, which Microsoft retired along with the classic Teams web shell — that
// route now serves "Classic Teams is no longer available" on BOTH
// teams.microsoft.com and teams.cloud.microsoft, and strips the path.
//
// The composer opens prefilled; tenants with "add online meeting to all
// meetings" enabled (the common default) turn it into a Teams meeting
// automatically, and otherwise it is a single toggle in the composer.
const OUTLOOK_COMPOSE_BASE = 'https://outlook.office.com/calendar/deeplink/compose';

// Outlook reads these as local wall time when no zone/offset is attached, which
// is exactly how meetings are stored — so no conversion, no UTC drift.
export function toLocalDateTime(date) {
  return format(date, "yyyy-MM-dd'T'HH:mm:ss");
}

// %20 for spaces, never '+' (URLSearchParams emits '+').
function encodeParams(params) {
  return Object.entries(params)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
}

export function buildOutlookComposeUrl({ subject, start, durationMinutes = 30, attendeeEmails = [], content } = {}) {
  if (!start) return null;
  const startDate = typeof start === 'string' ? parseISO(start) : start;
  if (Number.isNaN(startDate?.getTime?.())) return null;

  const query = encodeParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject,
    startdt: toLocalDateTime(startDate),
    enddt: toLocalDateTime(addMinutes(startDate, durationMinutes)),
    body: content,
    to: attendeeEmails.filter(Boolean).join(','),
    online: '1',
  });
  return `${OUTLOOK_COMPOSE_BASE}?${query}`;
}
