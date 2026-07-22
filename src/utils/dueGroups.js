import { parseISO, startOfDay, differenceInCalendarDays } from 'date-fns';

// Order in which urgency groups should be displayed.
export const DUE_GROUP_ORDER = ['overdue', 'today', 'thisWeek', 'later', 'noDate'];

export const DUE_GROUP_LABELS = {
  overdue:  'Overdue',
  today:    'Today',
  thisWeek: 'This week',
  later:    'Later',
  noDate:   'No date',
};

// Pure date-bucketing. Groups tasks by dueDate relative to `referenceDate`,
// comparing on calendar day (timezone-safe — no off-by-one across TZ/DST).
// dueDate is expected as a 'yyyy-MM-dd' string (or null/absent for No date).
export function bucketByDue(tasks, referenceDate = new Date()) {
  const today = startOfDay(referenceDate);
  const groups = { overdue: [], today: [], thisWeek: [], later: [], noDate: [] };

  for (const t of tasks) {
    if (!t.dueDate) { groups.noDate.push(t); continue; }
    const diff = differenceInCalendarDays(startOfDay(parseISO(t.dueDate)), today);
    if (diff < 0) groups.overdue.push(t);
    else if (diff === 0) groups.today.push(t);
    else if (diff <= 7) groups.thisWeek.push(t);
    else groups.later.push(t);
  }

  const byDue = (a, b) => a.dueDate.localeCompare(b.dueDate);
  groups.overdue.sort(byDue);
  groups.today.sort(byDue);
  groups.thisWeek.sort(byDue);
  groups.later.sort(byDue);

  return groups;
}
