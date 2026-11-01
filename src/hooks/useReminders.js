import { useEffect, useRef } from 'react';
import { format } from 'date-fns';
import { readSetting, writeSetting } from '../utils/storage';

const STAMP_KEY = 'planner_reminded_on';

// Opt-in daily due-task summary via the Notification API. Fires at most once
// per calendar day, on app open (no push server — notifications only happen
// while the app is running). Archived tasks and tasks on archived plans are
// excluded, matching what the user can actually see.
export function useReminders(tasks, plans, enabled) {
  const remindedOnRef = useRef(null);
  useEffect(() => {
    if (!enabled) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

    const today = format(new Date(), 'yyyy-MM-dd');
    if (remindedOnRef.current === today || readSetting(STAMP_KEY) === today) return;

    const visible = Object.values(tasks).filter(
      t => !t.archived && !t.completed && t.dueDate && !plans[t.planId]?.archived
    );
    const overdue = visible.filter(t => t.dueDate < today).length;
    const dueToday = visible.filter(t => t.dueDate === today).length;

    // Stamp even when there's nothing due so we don't re-evaluate all day.
    writeSetting(STAMP_KEY, today);
    remindedOnRef.current = today;
    if (overdue === 0 && dueToday === 0) return;

    const parts = [];
    if (overdue) parts.push(`${overdue} overdue task${overdue > 1 ? 's' : ''}`);
    if (dueToday) parts.push(`${dueToday} due today`);
    try {
      new Notification('Planner', { body: parts.join(' · '), icon: '/icon.svg', tag: 'planner-daily' });
    } catch {}
  }, [enabled, tasks, plans]);
}
