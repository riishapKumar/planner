import { addDays, format, parseISO } from 'date-fns';

// Duration includes both endpoints: start === due is a one-day task. Work in
// local calendar days so resizing across DST never shifts a displayed date.
export function resizeTaskDates(task, edge, days) {
  if ((!task.startDate && !task.dueDate) || !Number.isInteger(days) || !days || !['start', 'end'].includes(edge)) return null;
  const start = parseISO(task.startDate || task.dueDate);
  const end = parseISO(task.dueDate || task.startDate);
  let nextStart = start;
  let nextEnd = end;
  if (edge === 'start') {
    nextStart = addDays(start, days);
    if (nextStart > end) nextStart = end;
  } else {
    nextEnd = addDays(end, days);
    if (nextEnd < start) nextEnd = start;
  }
  const startDate = format(nextStart, 'yyyy-MM-dd');
  const dueDate = format(nextEnd, 'yyyy-MM-dd');
  if (startDate === task.startDate && dueDate === task.dueDate) return null;
  return { startDate, dueDate };
}
