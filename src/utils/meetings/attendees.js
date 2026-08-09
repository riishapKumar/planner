// Attendees must be addressable by email. Members without one simply can't be
// invited — the caller surfaces that rather than silently sending a broken
// invite with a name where an address belongs.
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
