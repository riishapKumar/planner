import { resolveAttendeeEmails } from './attendees';
import { buildOutlookComposeUrl } from './outlookCompose';

// A meeting provider turns a stored meeting record into a scheduling action.
//
//   schedule(meeting, ctx) -> { mode: 'redirect', url }   // hand off to Teams
//                          -> { mode: 'created', joinUrl } // created for us
//
// `capabilities.autoJoinUrl` is what the UI branches on: when false we ask the
// user to paste the join link back, when true we already have it. A future
// Microsoft Graph provider implements the same shape with autoJoinUrl: true and
// the paste step disappears without the panel being rewritten.
// Schedules through Outlook Web's event composer. NOTE: this deliberately does
// NOT use the Teams `/l/meeting/new` deep link — Microsoft retired that route
// with the classic Teams web shell and it now serves an error page. Outlook is
// where a Teams meeting actually gets created anyway.
export const outlookComposeProvider = {
  id: 'teams',
  label: 'Outlook',
  capabilities: { autoJoinUrl: false, canCancel: false },
  schedule(meeting, { members = {} } = {}) {
    const { emails, missing } = resolveAttendeeEmails(meeting.attendeeIds, members);
    const url = buildOutlookComposeUrl({
      subject: meeting.subject,
      start: meeting.start,
      durationMinutes: meeting.durationMinutes,
      attendeeEmails: emails,
      content: meeting.content,
    });
    return url ? { mode: 'redirect', url, missing } : null;
  },
};

const REGISTRY = { [outlookComposeProvider.id]: outlookComposeProvider };

export function getProvider(id = 'teams') {
  return Object.hasOwn(REGISTRY, id) ? REGISTRY[id] : outlookComposeProvider;
}

export const DURATION_OPTIONS = [15, 30, 45, 60, 90];

export function makeMeeting({ id, subject, start, durationMinutes = 30, attendeeIds = [] }) {
  const now = new Date().toISOString();
  return {
    id,
    provider: 'teams',
    subject: subject || '',
    start,
    durationMinutes,
    joinUrl: null,
    attendeeIds,
    createdAt: now,
    updatedAt: now,
  };
}
