import { buildTeamsScheduleUrl, resolveAttendeeEmails } from './teamsDeepLink';

// A meeting provider turns a stored meeting record into a scheduling action.
//
//   schedule(meeting, ctx) -> { mode: 'redirect', url }   // hand off to Teams
//                          -> { mode: 'created', joinUrl } // created for us
//
// `capabilities.autoJoinUrl` is what the UI branches on: when false we ask the
// user to paste the join link back, when true we already have it. A future
// Microsoft Graph provider implements the same shape with autoJoinUrl: true and
// the paste step disappears without the panel being rewritten.
export const teamsDeepLinkProvider = {
  id: 'teams',
  label: 'Microsoft Teams',
  capabilities: { autoJoinUrl: false, canCancel: false },
  schedule(meeting, { members = {} } = {}) {
    const { emails, missing } = resolveAttendeeEmails(meeting.attendeeIds, members);
    const url = buildTeamsScheduleUrl({
      subject: meeting.subject,
      start: meeting.start,
      durationMinutes: meeting.durationMinutes,
      attendeeEmails: emails,
      content: meeting.content,
    });
    return url ? { mode: 'redirect', url, missing } : null;
  },
};

const REGISTRY = { [teamsDeepLinkProvider.id]: teamsDeepLinkProvider };

export function getProvider(id = 'teams') {
  return REGISTRY[id] ?? teamsDeepLinkProvider;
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
