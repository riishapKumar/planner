import { describe, it, expect } from 'vitest';
import { format, addDays } from 'date-fns';
import { isOverdue, formatDate, formatDateFull, today, toISODate, getCalendarDays } from './dates';

const iso = (offsetDays) => format(addDays(new Date(), offsetDays), 'yyyy-MM-dd');

describe('isOverdue', () => {
  it('is true for a date before today', () => expect(isOverdue(iso(-1))).toBe(true));
  it('is false for today', () => expect(isOverdue(today())).toBe(false));
  it('is false for a future date', () => expect(isOverdue(iso(1))).toBe(false));
  it('is false for null/undefined', () => {
    expect(isOverdue(null)).toBe(false);
    expect(isOverdue(undefined)).toBe(false);
  });
});

describe('formatDate', () => {
  it('formats an ISO date string', () => expect(formatDate('2026-07-04')).toBe('Jul 4'));
  it('supports a custom format', () => expect(formatDate('2026-07-04', 'yyyy')).toBe('2026'));
  it('returns empty string for null', () => expect(formatDate(null)).toBe(''));
  it('returns empty string for garbage input instead of throwing', () => {
    expect(formatDate('not-a-date')).toBe('');
  });
  it('formatDateFull includes the year', () => expect(formatDateFull('2026-07-04')).toBe('Jul 4, 2026'));
});

describe('today / toISODate', () => {
  it('today() returns the LOCAL calendar date in yyyy-MM-dd', () => {
    expect(today()).toBe(format(new Date(), 'yyyy-MM-dd'));
  });
  it('toISODate formats a Date to yyyy-MM-dd', () => {
    expect(toISODate(new Date(2026, 6, 4))).toBe('2026-07-04');
  });
});

describe('getCalendarDays', () => {
  it('returns whole weeks (multiple of 7 cells)', () => {
    expect(getCalendarDays(2026, 6).length % 7).toBe(0);
  });
  it('starts on a Sunday', () => {
    expect(getCalendarDays(2026, 6)[0].getDay()).toBe(0);
  });
  it('contains the first and last day of the month', () => {
    const days = getCalendarDays(2026, 6); // July 2026
    const strs = days.map(d => format(d, 'yyyy-MM-dd'));
    expect(strs).toContain('2026-07-01');
    expect(strs).toContain('2026-07-31');
  });
  it('a 28-day month starting on Sunday needs no padding (Feb 2026)', () => {
    const days = getCalendarDays(2026, 1);
    expect(days).toHaveLength(28);
    expect(format(days[0], 'yyyy-MM-dd')).toBe('2026-02-01');
  });
});
