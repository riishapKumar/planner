import { addDays, addMonths, parseISO, format, getDate, setDate, getDaysInMonth } from 'date-fns';

const RECURRENCES = new Set(['daily', 'weekly', 'monthly']);
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);

// v5 did not record whether a completed occurrence had already advanced. Do
// not infer links from titles/dates or trust this previously unknown field.
export function migrateRecurrenceV5(state) {
  if (!record(state?.tasks)) return state;
  return {
    ...state,
    tasks: Object.fromEntries(Object.entries(state.tasks).map(([id, task]) => [id,
      record(task) ? { ...task, recurrenceProcessed: !!task.completed && RECURRENCES.has(task.recurrence) } : task,
    ])),
  };
}

// An occurrence evaluates recurrence once. Exhaustion also consumes that
// decision; changing a rule or reopening it never silently restarts a series.
export function nextOccurrence(task) {
  if (!task || task.completed || task.recurrenceProcessed || !RECURRENCES.has(task.recurrence)) return null;
  const anchor = task.recurrenceAnchor || {
    start: task.startDate ? getDate(parseISO(task.startDate)) : null,
    due: task.dueDate ? getDate(parseISO(task.dueDate)) : null,
  };
  const advance = (date, anchorDay) => {
    if (!date) return date;
    const base = parseISO(date);
    if (task.recurrence === 'monthly') {
      const nextMonth = addMonths(setDate(base, 1), 1);
      return format(setDate(nextMonth, Math.min(anchorDay ?? getDate(base), getDaysInMonth(nextMonth))), 'yyyy-MM-dd');
    }
    return format(addDays(base, task.recurrence === 'daily' ? 1 : 7), 'yyyy-MM-dd');
  };
  const startDate = advance(task.startDate, anchor.start);
  const dueDate = advance(task.dueDate, anchor.due);
  let recurrenceEnd = task.recurrenceEnd || null;
  if (recurrenceEnd?.type === 'after') {
    const remaining = typeof recurrenceEnd.remaining === 'number' ? recurrenceEnd.remaining : 1;
    if (remaining <= 1) return null;
    recurrenceEnd = { type: 'after', remaining: remaining - 1 };
  } else if (recurrenceEnd?.type === 'on' && recurrenceEnd.date) {
    const date = dueDate ?? startDate;
    if (!date || date > recurrenceEnd.date) return null;
  }
  return { startDate, dueDate, recurrenceEnd, recurrenceAnchor: anchor };
}

// null means no action: a generated identity must never overwrite any record.
// A processed/exhausted occurrence needs no successor ID to complete normally.
export function completeTaskEntries(task, nextId, now, tasks = {}) {
  if (!task || task.completed) return null;
  const next = nextOccurrence(task);
  if (next && (typeof nextId !== 'string' || !nextId || nextId === task.id || Object.hasOwn(tasks, nextId))) return null;
  const completed = { ...task, completed: true, updatedAt: now };
  if (RECURRENCES.has(task.recurrence)) completed.recurrenceProcessed = true;
  if (!next) return { [task.id]: completed };
  return {
    [task.id]: completed,
    [nextId]: {
      ...task, ...next, id: nextId, completed: false, recurrenceProcessed: false,
      checklist: (task.checklist || []).map(item => ({ ...item, completed: false })),
      // Meeting links and times belong to the completed occurrence.
      meeting: null, createdAt: now, updatedAt: now,
    },
  };
}
