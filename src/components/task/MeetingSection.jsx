import { Video, Trash2, ExternalLink, Link2, CalendarPlus, Users } from 'lucide-react';
import { generateId } from '../../utils/helpers';
import { today } from '../../utils/dates';
import { MemberPicker } from '../ui/MemberPicker';
import { DatePicker } from '../ui/DatePicker';
import { TimePicker } from '../ui/TimePicker';
import { CustomSelect } from '../ui/CustomSelect';
import { getProvider, makeMeeting, DURATION_OPTIONS } from '../../utils/meetings/providers';
import { resolveAttendeeEmails } from '../../utils/meetings/attendees';
import { downloadIcs } from '../../utils/meetings/ics';
import { isSafeJoinUrl, detectProvider, providerLabel } from '../../utils/meetings/joinUrl';
import { getMeetingInterval } from '../../utils/meetings/interval';

const splitStart = (start) => {
  const [date = '', time = ''] = (start || '').split('T');
  return { date: date || null, time: time || '09:00' };
};

// Meeting on a task. Phase 1 hands scheduling off to Teams' own dialog via a
// deep link (no auth, no setup); the user pastes the join link back if they
// want a one-click Join. A provider with `autoJoinUrl` skips that paste step.
export function MeetingSection({ task, members, update }) {
  const meeting = task.meeting;
  const provider = getProvider(meeting?.provider);
  const memberList = Object.values(members);

  const setMeeting = (fields) => update({ meeting: { ...meeting, ...fields, updatedAt: new Date().toISOString() } });

  const addMeeting = () => update({
    meeting: makeMeeting({
      id: generateId(),
      subject: task.title,
      start: `${task.dueDate || today()}T09:00`,
      // Everyone on the task is invited by default — the common case for a
      // meeting about that task.
      attendeeIds: [...(task.assigneeIds || [])],
    }),
  });

  if (!meeting) {
    return (
      <div>
        <p className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Meeting</p>
        <button
          onClick={addMeeting}
          className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border border-dashed border-gray-300 dark:border-gray-600 rounded-lg transition-colors w-full justify-center"
        >
          <Video size={14} /> Schedule a meeting
        </button>
      </div>
    );
  }

  const { date, time } = splitStart(meeting.start);
  const { missing } = resolveAttendeeEmails(meeting.attendeeIds, members);
  const scheduleAction = provider.schedule(meeting, { members });
  const interval = getMeetingInterval(meeting);
  const joinable = isSafeJoinUrl(meeting.joinUrl);
  const joinLabel = joinable ? providerLabel(detectProvider(meeting.joinUrl)) : null;

  // People on the task who aren't on the invite (assignees added after the
  // meeting was created).
  const unlistedAssignees = (task.assigneeIds || [])
    .filter(id => !(meeting.attendeeIds || []).includes(id))
    .map(id => members[id])
    .filter(Boolean);

  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Meeting</p>
        <button
          onClick={() => update({ meeting: null })}
          aria-label="Remove meeting"
          className="p-1 rounded-lg text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="space-y-2.5 p-3 bg-gray-50 dark:bg-gray-800 rounded-xl">
        <input
          value={meeting.subject}
          onChange={e => setMeeting({ subject: e.target.value })}
          placeholder="Meeting subject"
          aria-label="Meeting subject"
          className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1">
            <DatePicker value={date} onChange={v => setMeeting({ start: v ? `${v}T${time}` : null })} placeholder="Meeting date" />
          </div>
          <TimePicker
            className="sm:w-32"
            value={time}
            disabled={!date}
            onChange={v => { if (date) setMeeting({ start: `${date}T${v}` }); }}
            ariaLabel="Meeting time"
          />
          <CustomSelect
            label="Duration"
            className="sm:w-32"
            value={String(meeting.durationMinutes)}
            onChange={v => setMeeting({ durationMinutes: parseInt(v, 10) })}
            options={DURATION_OPTIONS.map(m => ({ value: String(m), label: `${m} min` }))}
          />
        </div>

        {memberList.length > 0 && (
          <div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-1.5">Attendees</p>
            <MemberPicker
              members={members}
              selectedIds={meeting.attendeeIds || []}
              onChange={(attendeeIds) => setMeeting({ attendeeIds })}
              label="Add person"
              emptyText="No attendees yet"
              noun="attendees"
            />
            {/* Assignees seed the list when the meeting is created; if people
                join the task afterwards, offer them rather than silently
                rewriting a list the user may have curated. */}
            {unlistedAssignees.length > 0 && (
              <button
                onClick={() => setMeeting({ attendeeIds: [...(meeting.attendeeIds || []), ...unlistedAssignees.map(m => m.id)] })}
                className="mt-1.5 flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Users size={11} />
                Add {unlistedAssignees.length === 1 ? unlistedAssignees[0].name : `${unlistedAssignees.length} task assignees`}
              </button>
            )}
            {missing.length > 0 && (
              <p className="text-[11px] text-amber-700 dark:text-amber-500 mt-1.5">
                No email on file for {missing.join(', ')} — they won&apos;t be invited. Add one in Members.
              </p>
            )}
          </div>
        )}

        {/* A recovered meeting can arrive without a date rather than with an
            invented one. It stays fully editable, but nothing can be sent or
            exported until a real date is chosen. */}
        {!meeting.start && (
          <p className="text-[11px] text-amber-700 dark:text-amber-500">
            This meeting has no date yet — pick one to send the invite or add it to a calendar.
          </p>
        )}
        {meeting.start && !interval && (
          <p className="text-[11px] text-amber-700 dark:text-amber-500">
            This meeting has an invalid date or duration — choose valid values before sending or exporting it.
          </p>
        )}

        <div className="flex flex-col sm:flex-row gap-2 pt-0.5">
          {scheduleAction?.url && (
            <a
              href={scheduleAction.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
            >
              <ExternalLink size={14} /> Open in {provider.label}
            </a>
          )}
          <button
            onClick={() => downloadIcs({ ...meeting, attendeeEmails: resolveAttendeeEmails(meeting.attendeeIds, members).emails })}
            disabled={!interval}
            className="flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
          >
            <CalendarPlus size={14} /> Add to calendar
          </button>
          {joinable && (
            <a
              href={meeting.joinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
            >
              <Video size={14} /> Join {joinLabel}
            </a>
          )}
        </div>

        {!provider.capabilities.autoJoinUrl && (
          <div>
            <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400 mb-1.5">
              <Link2 size={11} /> Paste the join link after sending the invite
            </div>
            <input
              value={meeting.joinUrl || ''}
              onChange={e => setMeeting({ joinUrl: e.target.value.trim() || null })}
              placeholder="https://teams.microsoft.com/l/meetup-join/..."
              aria-label="Meeting join link"
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {meeting.joinUrl && !joinable && (
              <p className="text-[11px] text-red-700 dark:text-red-400 mt-1">That doesn&apos;t look like a valid http(s) link.</p>
            )}
          </div>
        )}

        <p className="text-[11px] text-gray-500 dark:text-gray-400">
          Opens {provider.label} pre-filled — add the Teams link and send from there, or download the invite for any other calendar. Meetings don&apos;t carry over to the next recurrence.
        </p>
      </div>
    </div>
  );
}
