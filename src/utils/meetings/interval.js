import { addMinutes, parseISO } from 'date-fns';

// Imported records can carry positive, finite durations which still overflow
// Date's range. Both outward representations must refuse them without crashing
// the editor, so the person can correct the date or duration.
export function getMeetingInterval({ start, durationMinutes = 30 } = {}) {
  if (!(typeof start === 'string' || start instanceof Date) || !Number.isFinite(durationMinutes) || durationMinutes < 1) return null;
  const startDate = typeof start === 'string' ? parseISO(start) : start;
  if (!Number.isFinite(startDate.getTime())) return null;
  const endDate = addMinutes(startDate, durationMinutes);
  if (!Number.isFinite(endDate.getTime())) return null;
  return { startDate, endDate };
}
