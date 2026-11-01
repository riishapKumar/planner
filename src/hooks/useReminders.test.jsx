import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { format, addDays } from 'date-fns';
import { useReminders } from './useReminders';

const iso = (offset) => format(addDays(new Date(), offset), 'yyyy-MM-dd');

class MockNotification {
  static calls = [];
  static permission = 'granted';
  constructor(title, options) { MockNotification.calls.push({ title, options }); }
}

const plans = { p1: { id: 'p1', archived: false }, pArch: { id: 'pArch', archived: true } };
const baseTasks = {
  overdue: { id: 'overdue', planId: 'p1', dueDate: iso(-2), completed: false, archived: false },
  today:   { id: 'today',   planId: 'p1', dueDate: iso(0),  completed: false, archived: false },
  future:  { id: 'future',  planId: 'p1', dueDate: iso(5),  completed: false, archived: false },
  done:    { id: 'done',    planId: 'p1', dueDate: iso(-1), completed: true,  archived: false },
  arch:    { id: 'arch',    planId: 'p1', dueDate: iso(-1), completed: false, archived: true },
  onArchP: { id: 'onArchP', planId: 'pArch', dueDate: iso(-1), completed: false, archived: false },
};

beforeEach(() => {
  MockNotification.calls = [];
  MockNotification.permission = 'granted';
  vi.stubGlobal('Notification', MockNotification);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useReminders', () => {
  it('fires one daily summary counting only visible overdue/due-today tasks', () => {
    renderHook(() => useReminders(baseTasks, plans, true));
    expect(MockNotification.calls).toHaveLength(1);
    // overdue: 1 (completed/archived/archived-plan excluded), due today: 1
    expect(MockNotification.calls[0].options.body).toBe('1 overdue task · 1 due today');
    expect(localStorage.getItem('planner_reminded_on')).toBe(iso(0));
  });

  it('does not fire twice on the same day (stamp guard)', () => {
    const { rerender } = renderHook(({ t }) => useReminders(t, plans, true), { initialProps: { t: baseTasks } });
    rerender({ t: { ...baseTasks } }); // new object → effect re-runs, stamp blocks
    expect(MockNotification.calls).toHaveLength(1);
  });

  it('does nothing when disabled', () => {
    renderHook(() => useReminders(baseTasks, plans, false));
    expect(MockNotification.calls).toHaveLength(0);
    expect(localStorage.getItem('planner_reminded_on')).toBeNull();
  });

  it('does nothing without granted permission', () => {
    MockNotification.permission = 'default';
    renderHook(() => useReminders(baseTasks, plans, true));
    expect(MockNotification.calls).toHaveLength(0);
  });

  it('stamps but stays silent when nothing is due', () => {
    renderHook(() => useReminders({ future: baseTasks.future }, plans, true));
    expect(MockNotification.calls).toHaveLength(0);
    expect(localStorage.getItem('planner_reminded_on')).toBe(iso(0));
  });

  it('pluralizes overdue count', () => {
    const two = { ...baseTasks, overdue2: { id: 'o2', planId: 'p1', dueDate: iso(-3), completed: false, archived: false } };
    renderHook(() => useReminders(two, plans, true));
    expect(MockNotification.calls[0].options.body).toBe('2 overdue tasks · 1 due today');
  });

  it('handles denied settings storage and avoids repeated notifications within the tab', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    try {
      const { rerender } = renderHook(({ t }) => useReminders(t, plans, true), { initialProps: { t: baseTasks } });
      rerender({ t: { ...baseTasks } });
      expect(MockNotification.calls).toHaveLength(1);
    } finally { get.mockRestore(); set.mockRestore(); }
  });
});
