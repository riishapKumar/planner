import { describe, expect, it } from 'vitest';
import { resizeTaskDates } from './ganttResize';

const task = { startDate: '2028-02-28', dueDate: '2028-03-02' };

describe('Gantt edge resizing in local calendar days', () => {
  it('changes the start independently across leap day', () => {
    expect(resizeTaskDates(task, 'start', 2)).toEqual({ startDate: '2028-03-01', dueDate: '2028-03-02' });
    expect(task.startDate).toBe('2028-02-28');
  });

  it('extends the due date while preserving the start', () => {
    expect(resizeTaskDates(task, 'end', 3)).toEqual({ startDate: '2028-02-28', dueDate: '2028-03-05' });
  });

  it('clamps either edge to a one-day task instead of crossing the other edge', () => {
    expect(resizeTaskDates(task, 'start', 40)).toEqual({ startDate: '2028-03-02', dueDate: '2028-03-02' });
    expect(resizeTaskDates(task, 'end', -40)).toEqual({ startDate: '2028-02-28', dueDate: '2028-02-28' });
  });

  it('gives a start-only bar a duration when its due edge is extended', () => {
    expect(resizeTaskDates({ startDate: '2028-02-28', dueDate: null }, 'end', 2))
      .toEqual({ startDate: '2028-02-28', dueDate: '2028-03-01' });
  });

  it('preserves local dates across a DST transition and year boundary', () => {
    expect(resizeTaskDates({ startDate: '2026-03-07', dueDate: '2026-03-08' }, 'end', 1))
      .toEqual({ startDate: '2026-03-07', dueDate: '2026-03-09' });
    expect(resizeTaskDates({ startDate: '2026-12-31', dueDate: '2026-12-31' }, 'end', 1))
      .toEqual({ startDate: '2026-12-31', dueDate: '2027-01-01' });
  });

  it('returns no change for zero movement or an already-clamped one-day task', () => {
    expect(resizeTaskDates(task, 'end', 0)).toBeNull();
    expect(resizeTaskDates({ startDate: '2028-02-28', dueDate: '2028-02-28' }, 'start', 2)).toBeNull();
  });
});
