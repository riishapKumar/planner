import { format, isAfter, isBefore, isToday, startOfDay, parseISO, differenceInDays, addDays, startOfMonth, endOfMonth, eachDayOfInterval, getDay, startOfWeek, endOfWeek, isSameDay, isSameMonth } from 'date-fns';

export { format, isAfter, isBefore, isToday, startOfDay, parseISO, differenceInDays, addDays, startOfMonth, endOfMonth, eachDayOfInterval, getDay, startOfWeek, endOfWeek, isSameDay, isSameMonth };

export function isOverdue(dateStr) {
  if (!dateStr) return false;
  const date = typeof dateStr === 'string' ? parseISO(dateStr) : dateStr;
  return isBefore(startOfDay(date), startOfDay(new Date()));
}

export function formatDate(dateStr, fmt = 'MMM d') {
  if (!dateStr) return '';
  try {
    const date = typeof dateStr === 'string' ? parseISO(dateStr) : dateStr;
    return format(date, fmt);
  } catch {
    return '';
  }
}

export function formatDateFull(dateStr) {
  return formatDate(dateStr, 'MMM d, yyyy');
}

export function today() {
  return format(new Date(), 'yyyy-MM-dd');
}

export function toISODate(date) {
  return format(date, 'yyyy-MM-dd');
}

export function getCalendarDays(year, month) {
  const start = startOfMonth(new Date(year, month));
  const end = endOfMonth(new Date(year, month));
  const days = eachDayOfInterval({ start, end });
  const firstDow = getDay(start);
  const prefix = Array.from({ length: firstDow }, (_, i) => addDays(start, -(firstDow - i)));
  const totalCells = Math.ceil((firstDow + days.length) / 7) * 7;
  const suffix = Array.from({ length: totalCells - firstDow - days.length }, (_, i) => addDays(end, i + 1));
  return [...prefix, ...days, ...suffix];
}
