import React, { createContext, useContext, useReducer, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { addDays, addMonths, parseISO, format, getDate, setDate, getDaysInMonth } from 'date-fns';
import { generateSeedData } from '../utils/seed';
import { defaultPriorities } from '../utils/colors';
import { normalizeState } from './normalize';
import { createWorkspaceLease } from '../utils/workspaceLease';
import { rememberWorkspace } from '../utils/storage';
import { stageTextDraft, mergeTextDrafts, recoveryDraftSnapshot, releasedDraftConflicts } from '../utils/taskDrafts';

// Re-exported so existing importers (tests, migrate callers) keep working after
// the two-pass implementation moved into its own module.
export { normalizeState };

const PlannerContext = createContext(null);
const STORAGE_KEY = 'planner_v1';
// v5 changed the canonical shape in two ways, both of which a v4 reader would
// mishandle rather than merely ignore — which is why this is a version bump and
// not a silent tightening:
//   • plans/buckets may carry `recovered: true`, marking a container the
//     normalizer generated. Without it, a v4 reader can't tell a generated
//     container from a user's own plan and would create duplicates.
//   • `meeting.start` is now nullable, representing a meeting whose date could
//     not be recovered. A v4 reader assumes a start exists.
export const SCHEMA_VERSION = 5;

export function validateState(obj) {
  if (!obj || typeof obj !== 'object') return false;
  for (const k of ['plans', 'buckets', 'tasks', 'members', 'labels', 'priorities', 'filters']) {
    if (!obj[k] || typeof obj[k] !== 'object') return false;
  }
  return typeof obj.currentView === 'string';
}

// Migration stages run BEFORE normalization, so they must tolerate whatever a
// hand-edited file contains: a null task, a primitive, a `tasks` slice that
// isn't even an object. Malformed values are carried through untouched for
// normalizeState to drop — dereferencing them here would throw before repair
// could happen.
const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const taskEntries = (state) => (isRecord(state.tasks) ? Object.entries(state.tasks) : []);

// Forward-migrate a stored wrapper to the current schema. Returns the inner
// state at SCHEMA_VERSION, or null if it can't be migrated. Exported so file
// imports (workspace backups) get the same upgrade path as localStorage loads.
export function migrate(wrapper, { now } = {}) {
  // Callers include the file-import path, which passes straight in from
  // JSON.parse — so a hand-edited backup must come back as null, never throw.
  if (!wrapper || typeof wrapper !== 'object') return null;
  let version = wrapper.version;
  let state = wrapper.state;
  if (typeof version !== 'number' || !state || typeof state !== 'object') return null;
  if (version === 1) {
    // v1 had no `priorities` slice — add the defaults (existing tasks already
    // store priority keys that match the default ids, so nothing else changes).
    state = { ...state, priorities: state.priorities || defaultPriorities() };
    version = 2;
  }
  if (version === 2) {
    // v2 had no per-task `meeting`. Reads all use `task.meeting?.…` so absence
    // is already safe — this just normalizes the shape so exports and the
    // task factory agree.
    const tasks = Object.fromEntries(taskEntries(state).map(([id, t]) =>
      [id, isRecord(t) && t.meeting === undefined ? { ...t, meeting: null } : t]));
    state = { ...state, tasks };
    version = 3;
  }
  if (version === 3) {
    // v3 allowed exactly one assignee per task. Widen to a list, preserving the
    // existing person; `null` (unassigned) becomes an empty list. filters carry
    // the same rename so saved/quick filters keep working.
    const tasks = Object.fromEntries(taskEntries(state).map(([id, t]) => {
      if (!isRecord(t)) return [id, t];
      const { assigneeId, ...rest } = t;
      return [id, { ...rest, assigneeIds: assigneeId ? [assigneeId] : (t.assigneeIds || []) }];
    }));
    state = { ...state, tasks };
    version = 4;
  }
  if (version === 4) {
    // `recovered` had no canonical meaning before v5, so a v4 record carrying it
    // is an unknown property — not a claim to be a system container. Stripping
    // it here stops a hand-edited (or merely odd) user plan from being adopted
    // as the recovery container and having orphan tasks filed into it.
    const strip = (slice) => {
      if (!isRecord(slice)) return slice;
      return Object.fromEntries(Object.entries(slice).map(([id, r]) => {
        if (!isRecord(r)) return [id, r];
        const { recovered: _unknownInV4, ...rest } = r;
        return [id, rest];
      }));
    };
    state = { ...state, plans: strip(state.plans), buckets: strip(state.buckets) };
    version = 5;
  }
  // Every entry point that trusts stored data goes through here (localStorage
  // load and workspace file import), so this is the one place to repair it.
  // `now` is threaded from the load/import boundary so one repair uses a single
  // reference instant and the result is reproducible.
  return version === SCHEMA_VERSION ? normalizeState(state, { now }) : null;
}

// Loading is read-only. Even copying unreadable bytes to the backup key waits
// for exclusive ownership; replacing the original additionally needs consent.
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { state: null, raw: null, problem: null };
    const wrapper = JSON.parse(raw);
    if (!wrapper || typeof wrapper.version !== 'number') return { state: null, raw, problem: 'unreadable' };
    // One reference instant for the whole repair — this is the load boundary
    // that makes normalization reproducible instead of clock-dependent.
    const state = migrate(wrapper, { now: new Date().toISOString() });
    if (!state || !validateState(state)) return { state: null, raw, problem: 'unreadable' };
    return { state, raw, problem: null };
  } catch {
    return { state: null, raw, problem: raw !== null ? 'unreadable' : 'unavailable' };
  }
}

// Returns true when the write succeeded so the provider can surface failures
// (e.g. QuotaExceededError) instead of silently losing every edit after them.
function save(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: SCHEMA_VERSION, state }));
    return true;
  } catch (err) {
    console.error('Planner: failed to save to localStorage', err);
    return false;
  }
}

const EMPTY_FILTERS = {
  search: '', priorities: [], assigneeIds: [], labelIds: [],
  dueDateStart: null, dueDateEnd: null, completionStatus: 'all',
};

// Single source of truth for the "not archived" rule, reused by the selectors
// and the stats helper so the invariant has one definition.
const isActive = (t) => !t.archived;

const ZERO_STATS = Object.freeze({ total: 0, completed: 0, overdue: 0, dueToday: 0, inProgress: 0, pct: 0, checklistTotal: 0, checklistDone: 0, checklistPct: 0 });

// Deleting a member/label/priority must also remove it from any active filter,
// otherwise an invisible ghost filter matches nothing forever (and persists).
const stripFromFilters = (filters, key, id) =>
  filters[key]?.includes(id) ? { ...filters, [key]: filters[key].filter(x => x !== id) } : filters;

// Pure filter predicate applied by every view (board, gantt, schedule, my
// tasks). Exported so the filter rules are unit-testable.
export function filterTasks(tasks, filters) {
  const { search, priorities, assigneeIds, labelIds, dueDateStart, dueDateEnd, completionStatus } = filters;
  return tasks.filter(t => {
    if (search) {
      const q = search.toLowerCase();
      if (!t.title.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q)) return false;
    }
    if (priorities.length && !priorities.includes(t.priority)) return false;
    // A task matches if ANY of its assignees is selected. `null` in the filter
    // means "unassigned" (the Unassigned quick preset), which matches an empty
    // assignee list rather than a person.
    if (assigneeIds.length) {
      const taskAssignees = t.assigneeIds || [];
      const matchesPerson = taskAssignees.some(id => assigneeIds.includes(id));
      const matchesUnassigned = assigneeIds.includes(null) && taskAssignees.length === 0;
      if (!matchesPerson && !matchesUnassigned) return false;
    }
    if (labelIds.length && !labelIds.some(l => (t.labelIds || []).includes(l))) return false;
    // When a due-date range is set, tasks without a due date don't match.
    if ((dueDateStart || dueDateEnd) && !t.dueDate) return false;
    if (dueDateStart && t.dueDate && t.dueDate < dueDateStart) return false;
    if (dueDateEnd && t.dueDate && t.dueDate > dueDateEnd) return false;
    if (completionStatus === 'completed' && !t.completed) return false;
    if (completionStatus === 'incomplete' && t.completed) return false;
    return true;
  });
}

// Pure stats helper. Accepts a plan's tasks (archived ones are ignored here so the
// caller can pass the raw plan task list). Whole-task fields are unchanged from the
// original getPlanStats; checklist aggregates are added.
export function computePlanStats(tasks) {
  const active = tasks.filter(isActive);
  const total = active.length;
  const completed = active.filter(t => t.completed).length;
  // Local-time today: due dates are written with local format(…,'yyyy-MM-dd'),
  // so comparing against the UTC date (toISOString) misclassifies overdue/today
  // for any non-UTC user during part of every day.
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const overdue = active.filter(t => !t.completed && t.dueDate && t.dueDate < todayStr).length;
  const dueToday = active.filter(t => !t.completed && t.dueDate === todayStr).length;
  const inProgress = total - completed;
  const pct = total ? Math.round((completed / total) * 100) : 0;
  let checklistTotal = 0, checklistDone = 0;
  for (const t of active) {
    const cl = t.checklist || [];
    checklistTotal += cl.length;
    checklistDone += cl.filter(c => c.completed).length;
  }
  const checklistPct = checklistTotal ? Math.round((checklistDone / checklistTotal) * 100) : 0;
  return { total, completed, overdue, dueToday, inProgress, pct, checklistTotal, checklistDone, checklistPct };
}

function seedState() {
  const seed = generateSeedData();
  return { ...seed.state, currentPlanId: seed.firstPlanId };
}

// Completion semantics for one task, shared by single and bulk complete.
// Returns tasks-slice patches: the completed original plus, for recurring
// tasks whose end condition allows it, the next occurrence under `nextId`.
// Recurrence end: null = forever; {type:'after',remaining} counts occurrences
// left INCLUDING the current; {type:'on',date} stops once the next occurrence
// would pass the end date.
function completeTaskEntries(task, nextId, now) {
  const completedTask = { ...task, completed: true, updatedAt: now };
  // Non-recurring: just complete it, generate nothing.
  if (!task.recurrence) return { [task.id]: completedTask };

  // Monthly series anchor to their original day-of-month so a task due on the
  // 31st clamps in short months (Feb 28) but RETURNS to the 31st afterwards
  // instead of drifting permanently. The anchor is captured on first advance
  // and carried on every generated occurrence.
  const anchor = task.recurrenceAnchor || {
    start: task.startDate ? getDate(parseISO(task.startDate)) : null,
    due: task.dueDate ? getDate(parseISO(task.dueDate)) : null,
  };

  const advance = (dateStr, anchorDay) => {
    if (!dateStr) return dateStr;       // only advance dates that exist
    const base = parseISO(dateStr);
    if (task.recurrence === 'monthly') {
      const nextMonth = addMonths(setDate(base, 1), 1);
      const day = Math.min(anchorDay ?? getDate(base), getDaysInMonth(nextMonth));
      return format(setDate(nextMonth, day), 'yyyy-MM-dd');
    }
    const d = task.recurrence === 'daily' ? addDays(base, 1) : addDays(base, 7);
    return format(d, 'yyyy-MM-dd');
  };
  const nextStart = advance(task.startDate, anchor.start);
  const nextDue = advance(task.dueDate, anchor.due);

  const end = task.recurrenceEnd || null;
  let generate = true;
  let nextEnd = end;
  if (end && end.type === 'after') {
    const remaining = typeof end.remaining === 'number' ? end.remaining : 1;
    if (remaining <= 1) generate = false;
    else nextEnd = { type: 'after', remaining: remaining - 1 };
  } else if (end && end.type === 'on' && end.date) {
    // Compare whichever date the next occurrence actually carries (due, else
    // start). A series with no dates at all can't outlive an "ends on"
    // condition — stop it rather than recur forever.
    const cmp = nextDue ?? nextStart;
    if (!cmp || cmp > end.date) generate = false;
  }

  if (!generate) return { [task.id]: completedTask };
  return {
    [task.id]: completedTask,
    [nextId]: {
      ...task,
      id: nextId,
      completed: false,
      checklist: (task.checklist || []).map(c => ({ ...c, completed: false })),
      // The meeting belonged to THIS occurrence — carrying it forward would
      // hand the next one a stale join link and a time already in the past.
      meeting: null,
      startDate: nextStart,
      dueDate: nextDue,
      recurrenceEnd: nextEnd,
      recurrenceAnchor: anchor,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export function reducer(state, action) {
  const now = new Date().toISOString();
  switch (action.type) {
    // Plans
    case 'CREATE_PLAN': {
      const p = action.payload;
      return { ...state, plans: { ...state.plans, [p.id]: p }, currentPlanId: p.id, currentView: 'board' };
    }
    case 'UPDATE_PLAN': {
      if (!state.plans[action.payload.id]) return state;
      return { ...state, plans: { ...state.plans, [action.payload.id]: { ...state.plans[action.payload.id], ...action.payload } } };
    }
    case 'DELETE_PLAN': {
      if (!state.plans[action.payload]) return state;
      const { [action.payload]: _p, ...plans } = state.plans;
      const buckets = Object.fromEntries(Object.entries(state.buckets).filter(([, b]) => b.planId !== action.payload));
      const tasks = Object.fromEntries(Object.entries(state.tasks).filter(([, t]) => t.planId !== action.payload));
      // Keep the current plan unless it was the one deleted; then fall back to
      // the first remaining ACTIVE plan (an archived one isn't shown in the
      // sidebar, so landing on it would strand the user).
      let currentPlanId = state.currentPlanId;
      if (!currentPlanId || !plans[currentPlanId]) {
        currentPlanId = Object.values(plans).find(p => !p.archived)?.id ?? null;
      }
      return { ...state, plans, buckets, tasks, currentPlanId };
    }
    case 'SET_CURRENT_PLAN':
      return { ...state, currentPlanId: action.payload, currentView: 'board', filters: EMPTY_FILTERS };
    case 'ARCHIVE_PLAN': {
      if (!state.plans[action.payload]) return state;
      const plans = { ...state.plans, [action.payload]: { ...state.plans[action.payload], archived: true } };
      let currentPlanId = state.currentPlanId;
      if (currentPlanId === action.payload) {
        const firstActive = Object.values(plans).find(p => !p.archived);
        currentPlanId = firstActive ? firstActive.id : null;
      }
      return { ...state, plans, currentPlanId };
    }
    case 'UNARCHIVE_PLAN': {
      if (!state.plans[action.payload]) return state;
      return { ...state, plans: { ...state.plans, [action.payload]: { ...state.plans[action.payload], archived: false } } };
    }

    // Buckets
    case 'CREATE_BUCKET': {
      const b = action.payload;
      return { ...state, buckets: { ...state.buckets, [b.id]: b } };
    }
    case 'UPDATE_BUCKET': {
      if (!state.buckets[action.payload.id]) return state;
      return { ...state, buckets: { ...state.buckets, [action.payload.id]: { ...state.buckets[action.payload.id], ...action.payload } } };
    }
    case 'DELETE_BUCKET': {
      if (!state.buckets[action.payload]) return state;
      const { [action.payload]: _b, ...buckets } = state.buckets;
      const tasks = Object.fromEntries(Object.entries(state.tasks).filter(([, t]) => t.bucketId !== action.payload));
      return { ...state, buckets, tasks };
    }
    case 'REORDER_BUCKETS': {
      if (!action.payload.some(id => state.buckets[id])) return state;
      const updated = { ...state.buckets };
      action.payload.forEach((id, i) => { if (updated[id]) updated[id] = { ...updated[id], order: i }; });
      return { ...state, buckets: updated };
    }

    // Tasks
    case 'CREATE_TASK': {
      const t = action.payload;
      return { ...state, tasks: { ...state.tasks, [t.id]: t } };
    }
    case 'UPDATE_TASK': {
      if (!state.tasks[action.payload.id]) return state;
      return { ...state, tasks: { ...state.tasks, [action.payload.id]: { ...state.tasks[action.payload.id], ...action.payload, updatedAt: now } } };
    }
    case 'DELETE_TASK': {
      if (!state.tasks[action.payload]) return state;
      const { [action.payload]: _t, ...tasks } = state.tasks;
      return { ...state, tasks };
    }
    case 'REORDER_TASKS': {
      if (!action.payload.some(({ id }) => state.tasks[id])) return state;
      const updated = { ...state.tasks };
      action.payload.forEach(({ id, order, bucketId }) => {
        if (updated[id]) updated[id] = { ...updated[id], order, bucketId, updatedAt: now };
      });
      return { ...state, tasks: updated };
    }
    case 'COMPLETE_RECURRING_TASK': {
      const { id, nextId } = action.payload;
      const task = state.tasks[id];
      if (!task) return state;            // missing → no-op
      if (task.completed) return state;   // already complete → no duplicate occurrence
      return { ...state, tasks: { ...state.tasks, ...completeTaskEntries(task, nextId, now) } };
    }
    case 'BULK_COMPLETE_TASKS': {
      // entries: [{ id, nextId }] — nextIds are pre-generated per task so the
      // reducer stays pure. Same completion semantics as single complete, so
      // bulk-completing a recurring task also spawns its next occurrence.
      const tasks = { ...state.tasks };
      let changed = false;
      action.payload.entries.forEach(({ id, nextId }) => {
        const task = tasks[id];
        if (!task || task.completed) return;
        Object.assign(tasks, completeTaskEntries(task, nextId, now));
        changed = true;
      });
      return changed ? { ...state, tasks } : state;
    }
    case 'ARCHIVE_TASK': {
      if (!state.tasks[action.payload]) return state;
      return { ...state, tasks: { ...state.tasks, [action.payload]: { ...state.tasks[action.payload], archived: true } } };
    }
    case 'UNARCHIVE_TASK': {
      if (!state.tasks[action.payload]) return state;
      return { ...state, tasks: { ...state.tasks, [action.payload]: { ...state.tasks[action.payload], archived: false } } };
    }
    case 'BULK_UPDATE_TASKS': {
      const { ids, fields } = action.payload;
      const tasks = { ...state.tasks };
      let changed = false;
      ids.forEach(id => { if (tasks[id]) { tasks[id] = { ...tasks[id], ...fields, updatedAt: now }; changed = true; } });
      return changed ? { ...state, tasks } : state;
    }
    case 'BULK_DELETE_TASKS': {
      const idSet = new Set(action.payload.ids);
      const entries = Object.entries(state.tasks).filter(([id]) => !idSet.has(id));
      if (entries.length === Object.keys(state.tasks).length) return state;
      return { ...state, tasks: Object.fromEntries(entries) };
    }

    // Members
    case 'CREATE_MEMBER': {
      const m = action.payload;
      return { ...state, members: { ...state.members, [m.id]: m } };
    }
    case 'UPDATE_MEMBER': {
      if (!state.members[action.payload.id]) return state;
      return { ...state, members: { ...state.members, [action.payload.id]: { ...state.members[action.payload.id], ...action.payload } } };
    }
    case 'DELETE_MEMBER': {
      if (!state.members[action.payload]) return state;
      const { [action.payload]: _m, ...members } = state.members;
      // Drop the deleted person from every task's assignee list. Tasks they
      // weren't on keep their identity so `undoable` can skip untouched work.
      const tasks = Object.fromEntries(Object.entries(state.tasks).map(([id, t]) => {
        const ids = t.assigneeIds || [];
        return [id, ids.includes(action.payload) ? { ...t, assigneeIds: ids.filter(a => a !== action.payload) } : t];
      }));
      return { ...state, members, tasks, filters: stripFromFilters(state.filters, 'assigneeIds', action.payload) };
    }

    // Labels
    case 'CREATE_LABEL': {
      const l = action.payload;
      return { ...state, labels: { ...state.labels, [l.id]: l } };
    }
    case 'UPDATE_LABEL': {
      if (!state.labels[action.payload.id]) return state;
      return { ...state, labels: { ...state.labels, [action.payload.id]: { ...state.labels[action.payload.id], ...action.payload } } };
    }
    case 'DELETE_LABEL': {
      if (!state.labels[action.payload]) return state;
      const { [action.payload]: _l, ...labels } = state.labels;
      const tasks = Object.fromEntries(Object.entries(state.tasks).map(([id, t]) =>
        [id, { ...t, labelIds: (t.labelIds || []).filter(x => x !== action.payload) }]
      ));
      return { ...state, labels, tasks, filters: stripFromFilters(state.filters, 'labelIds', action.payload) };
    }

    // Priorities
    case 'CREATE_PRIORITY': {
      const p = action.payload;
      return { ...state, priorities: { ...state.priorities, [p.id]: p } };
    }
    case 'UPDATE_PRIORITY': {
      if (!state.priorities[action.payload.id]) return state;
      return { ...state, priorities: { ...state.priorities, [action.payload.id]: { ...state.priorities[action.payload.id], ...action.payload } } };
    }
    case 'DELETE_PRIORITY': {
      if (!state.priorities[action.payload]) return state;
      const remaining = Object.values(state.priorities)
        .filter(p => p.id !== action.payload)
        .sort((a, b) => a.order - b.order);
      if (remaining.length === 0) return state; // never delete the last priority
      const { [action.payload]: _p, ...priorities } = state.priorities;
      const fallback = remaining[0].id;
      const tasks = Object.fromEntries(Object.entries(state.tasks).map(([id, t]) =>
        [id, t.priority === action.payload ? { ...t, priority: fallback } : t]
      ));
      return { ...state, priorities, tasks, filters: stripFromFilters(state.filters, 'priorities', action.payload) };
    }
    case 'REORDER_PRIORITIES': {
      if (!action.payload.some(id => state.priorities[id])) return state;
      const updated = { ...state.priorities };
      action.payload.forEach((id, i) => { if (updated[id]) updated[id] = { ...updated[id], order: i }; });
      return { ...state, priorities: updated };
    }

    // UI
    case 'SET_VIEW': return { ...state, currentView: action.payload };
    case 'SET_FILTER': return { ...state, filters: { ...state.filters, ...action.payload } };
    case 'CLEAR_FILTERS': return { ...state, filters: EMPTY_FILTERS };
    case 'TOGGLE_DARK': return { ...state, darkMode: !state.darkMode };
    case 'TOGGLE_SIDEBAR': return { ...state, sidebarCollapsed: !state.sidebarCollapsed };
    case 'IMPORT_STATE': {
      const p = action.payload;
      return {
        ...state,
        filters: EMPTY_FILTERS,
        currentView: 'board',
        plans: p.plans,
        buckets: p.buckets,
        tasks: p.tasks,
        members: p.members,
        labels: p.labels,
        priorities: p.priorities || state.priorities,
        currentPlanId: Object.keys(p.plans)[0] ?? null,
      };
    }
    case 'IMPORT_PLAN': {
      // payload is already transformed (fresh ids, rewired refs). Merge additively.
      const { plan, buckets, tasks, members, labels, priorities = [] } = action.payload;
      const newBuckets = { ...state.buckets };
      buckets.forEach(b => { newBuckets[b.id] = b; });
      const newTasks = { ...state.tasks };
      const newPriorities = { ...state.priorities };
      priorities.forEach(p => { newPriorities[p.id] = p; });
      const fallbackPriority = Object.values(newPriorities).sort((a, b) => a.order - b.order)[0]?.id;
      tasks.forEach(t => { newTasks[t.id] = { ...t, priority: Object.hasOwn(newPriorities, t.priority) ? t.priority : fallbackPriority }; });
      const newMembers = { ...state.members };
      members.forEach(m => { newMembers[m.id] = m; });
      const newLabels = { ...state.labels };
      labels.forEach(l => { newLabels[l.id] = l; });
      return {
        ...state,
        plans: { ...state.plans, [plan.id]: plan },
        buckets: newBuckets,
        tasks: newTasks,
        members: newMembers,
        labels: newLabels,
        priorities: newPriorities,
        currentPlanId: plan.id,
        currentView: 'board',
      };
    }
    default: return state;
  }
}

const EXCLUDED_FROM_HISTORY = new Set([
  'SET_VIEW', 'SET_FILTER', 'CLEAR_FILTERS', 'SET_CURRENT_PLAN', 'TOGGLE_DARK', 'TOGGLE_SIDEBAR',
]);

// Undo/redo restore CONTENT, not navigation. History snapshots include the UI
// slices, but those change via history-excluded actions, so restoring them
// would teleport the user (undo a task edit → jump back to the plan/view/theme
// you were on at snapshot time). Keep the user's current UI state, with one
// guard: if the restored content no longer contains the current plan, fall
// back to a plan that exists.
const UI_KEYS = ['currentPlanId', 'currentView', 'filters', 'darkMode', 'sidebarCollapsed'];
function restoreContent(snapshot, current) {
  const merged = { ...snapshot };
  UI_KEYS.forEach(k => { merged[k] = current[k]; });
  // Keep navigation/filter choices, but an undone create can remove the very
  // entity a current filter selects. A dangling selection would hide every task
  // without a remaining control that can identify that deleted entity.
  for (const [field, slice] of [['priorities', 'priorities'], ['assigneeIds', 'members'], ['labelIds', 'labels']]) {
    const selected = merged.filters?.[field];
    if (!Array.isArray(selected)) continue;
    const valid = selected.filter(id => (field === 'assigneeIds' && id === null) || Object.hasOwn(merged[slice] || {}, id));
    if (valid.length !== selected.length) merged.filters = { ...merged.filters, [field]: valid };
  }
  if (merged.currentPlanId && !merged.plans[merged.currentPlanId]) {
    merged.currentPlanId =
      (snapshot.currentPlanId && merged.plans[snapshot.currentPlanId]) ? snapshot.currentPlanId
        : (Object.values(merged.plans).find(p => !p.archived)?.id ?? null);
  }
  return merged;
}

export function undoable(baseReducer) {
  return function (fullState, action) {
    if (action.type === 'LOAD_WORKSPACE') return { past: [], present: action.payload, future: [] };
    if (action.type === 'UNDO') {
      if (fullState.past.length === 0) return fullState;
      const previous = fullState.past[fullState.past.length - 1];
      return {
        past: fullState.past.slice(0, -1),
        present: restoreContent(previous, fullState.present),
        future: [fullState.present, ...fullState.future],
      };
    }
    if (action.type === 'REDO') {
      if (fullState.future.length === 0) return fullState;
      const next = fullState.future[0];
      return {
        past: [...fullState.past, fullState.present],
        present: restoreContent(next, fullState.present),
        future: fullState.future.slice(1),
      };
    }
    const next = baseReducer(fullState.present, action);
    if (next === fullState.present) return fullState;
    if (EXCLUDED_FROM_HISTORY.has(action.type)) return { ...fullState, present: next };
    return { past: [...fullState.past, fullState.present].slice(-50), present: next, future: [] };
  };
}

export function PlannerProvider({ children }) {
  const [initialLoad] = useState(load);
  const [fullState, baseDispatch] = useReducer(
    undoable(reducer),
    initialLoad,
    loaded => ({ past: [], present: loaded.state || seedState(), future: [] })
  );
  const { present: state, past, future } = fullState;
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;
  const [saveFailed, setSaveFailed] = useState(initialLoad.problem === 'unavailable');
  const [ownership, setOwnership] = useState('pending');
  const [recoveryRaw, setRecoveryRaw] = useState(initialLoad.problem === 'unreadable' ? initialLoad.raw : null);
  const [unsavedWorkspaces, setUnsavedWorkspaces] = useState([]);
  const [draftEpoch, setDraftEpoch] = useState(0);
  const taskDraftsRef = useRef(new Map());
  const releasedDraftsRef = useRef([]);
  const leaseRef = useRef(null);
  const storageReadableRef = useRef(true);
  const recoveryRef = useRef(recoveryRaw);
  const saveRef = useRef(null);
  const latestStateRef = useRef(state);
  const lastFlushSnapshotRef = useRef(state);

  const retainUnsaved = useCallback(snapshot => {
    setUnsavedWorkspaces(previous => previous.includes(snapshot) ? previous : [...previous, snapshot]);
  }, []);

  const exposeReleasedConflicts = useCallback((latest, final = false) => {
    releasedDraftsRef.current = releasedDraftsRef.current.filter(candidate => {
      // If a reader cannot load/validate current storage, it cannot prove the
      // old focused text is still present. Expose that copy conservatively.
      if (latest === null || releasedDraftConflicts(candidate, latest)) {
        retainUnsaved(candidate.snapshot);
        return false;
      }
      // Matching saved text can still change while a different tab owns the
      // lock. Keep that candidate until either a conflict is exposed or this
      // tab acquires ownership and its current load is authoritative.
      return !final;
    });
  }, [retainUnsaved]);

  const getWorkspaceSnapshot = useCallback(() => {
    const { snapshot, conflicts } = mergeTextDrafts(latestStateRef.current, taskDraftsRef.current.values());
    for (const entry of conflicts) {
      retainUnsaved(recoveryDraftSnapshot(entry));
      taskDraftsRef.current.delete(entry.taskId);
    }
    if (conflicts.length) setDraftEpoch(value => value + 1);
    rememberWorkspace(snapshot);
    return snapshot;
  }, [retainUnsaved]);

  // A queued blur commit is not yet the committed React snapshot. Keep its
  // overlay until those exact values are observed, so lifecycle saves cannot
  // fall into the dispatch-before-commit gap.
  useEffect(() => {
    latestStateRef.current = state;
    for (const entry of taskDraftsRef.current.values()) {
      const task = state.tasks[entry.taskId];
      if (task && Object.entries(entry.values).every(([field, value]) => (task[field] ?? '') === value)) {
        taskDraftsRef.current.delete(entry.taskId);
      }
    }
    getWorkspaceSnapshot();
  }, [state, getWorkspaceSnapshot]);

  const canEdit = ownership === 'writer' && recoveryRaw === null;

  const commitTaskDraft = useCallback(taskId => {
    if (!leaseRef.current?.ownsLock || recoveryRef.current !== null) return;
    const entry = taskDraftsRef.current.get(taskId);
    if (!entry || entry.committing) return;
    const current = latestStateRef.current.tasks[taskId];
    if (mergeTextDrafts(latestStateRef.current, [entry]).conflicts.length) { getWorkspaceSnapshot(); return; }
    const lastPending = entry.pendingCommits.at(-1);
    const fields = Object.fromEntries(Object.entries(entry.values).filter(([field, value]) =>
      (current[field] ?? '') !== value || (lastPending && field in lastPending && lastPending[field] !== value)));
    if (!Object.keys(fields).length) { taskDraftsRef.current.delete(taskId); return; }
    entry.committing = true;
    entry.pendingCommits.push({ ...entry.values });
    baseDispatch({ type: 'UPDATE_TASK', payload: { id: taskId, ...fields } });
  }, [getWorkspaceSnapshot]);

  const dispatch = useCallback(action => {
    // Guard the live lease. Undo/import/delete intentionally replace content;
    // settle the current text edit as one history entry before that action and
    // invalidate its overlay so it cannot replay over reverted/imported data.
    if (!leaseRef.current?.ownsLock || recoveryRef.current !== null) return;
    if (['UNDO', 'REDO', 'IMPORT_STATE', 'DELETE_TASK', 'DELETE_BUCKET', 'DELETE_PLAN'].includes(action.type)) {
      for (const id of taskDraftsRef.current.keys()) commitTaskDraft(id);
      taskDraftsRef.current.clear();
      setDraftEpoch(value => value + 1);
    }
    baseDispatch(action);
  }, [commitTaskDraft]);

  const flush = useCallback(() => {
    clearTimeout(saveRef.current);
    if (!leaseRef.current?.ownsLock || recoveryRef.current !== null) return null;
    const snapshot = getWorkspaceSnapshot();
    lastFlushSnapshotRef.current = snapshot;
    const saved = storageReadableRef.current && save(snapshot);
    setSaveFailed(!saved);
    return saved;
  }, [getWorkspaceSnapshot]);

  const stageTaskDraft = useCallback((taskId, field, value) => {
    if (!leaseRef.current?.ownsLock || recoveryRef.current !== null) return false;
    if (!stageTextDraft(taskDraftsRef.current, latestStateRef.current, taskId, field, value, new Date().toISOString())) return false;
    rememberWorkspace(mergeTextDrafts(latestStateRef.current, taskDraftsRef.current.values()).snapshot);
    clearTimeout(saveRef.current);
    saveRef.current = setTimeout(flush, 300);
    return true;
  }, [flush]);

  useEffect(() => {
    const acquire = () => {
      leaseRef.current?.release();
      setOwnership('pending');
      leaseRef.current = createWorkspaceLease({
        onStatus: setOwnership,
        onAcquire: () => {
          const loaded = load();
          const latest = loaded.state || seedState();
          exposeReleasedConflicts(loaded.problem ? null : latest, true);
          // Never let a cached editor register or replay its old local text
          // against the freshly loaded owner's workspace.
          taskDraftsRef.current.clear();
          setDraftEpoch(value => value + 1);
          storageReadableRef.current = loaded.problem !== 'unavailable';
          recoveryRef.current = loaded.problem === 'unreadable' ? loaded.raw : null;
          setRecoveryRaw(recoveryRef.current);
          setSaveFailed(loaded.problem === 'unavailable');
          if (recoveryRef.current !== null) {
            // This is the only automatic repair backup write, and acquisition
            // already holds the exclusive lock. Never replace the original
            // unreadable value without explicit recovery confirmation.
            try { localStorage.setItem(STORAGE_KEY + '_backup_unreadable', loaded.raw); } catch {}
          }
          latestStateRef.current = latest;
          baseDispatch({ type: 'LOAD_WORKSPACE', payload: latest });
        },
      });
    };
    const release = () => {
      const saved = flush();
      const fields = Array.from(taskDraftsRef.current.values(), entry => ({ taskId: entry.taskId, values: { ...entry.values } }));
      if (saved === false) retainUnsaved(lastFlushSnapshotRef.current);
      else if (saved === true && fields.length) {
        // Even a successful release can leave a dirty local editor in BFCache.
        // Keep its candidate until reacquisition compares the touched fields
        // with the new owner's saved values, instead of silently dropping it.
        releasedDraftsRef.current.push({ snapshot: lastFlushSnapshotRef.current, fields });
      }
      taskDraftsRef.current.clear();
      setDraftEpoch(value => value + 1);
      leaseRef.current?.release();
      setOwnership('pending');
    };
    const refreshReader = () => {
      const loaded = load();
      storageReadableRef.current = loaded.problem !== 'unavailable';
      setSaveFailed(loaded.problem === 'unavailable');
      if (loaded.problem) exposeReleasedConflicts(null);
      if (loaded.problem === 'unavailable') return; // retain the last recoverable bytes and visible snapshot
      recoveryRef.current = loaded.problem === 'unreadable' ? loaded.raw : null;
      setRecoveryRaw(recoveryRef.current);
      if (loaded.state || loaded.problem === null) {
        const latest = loaded.state || seedState();
        exposeReleasedConflicts(latest);
        baseDispatch({ type: 'LOAD_WORKSPACE', payload: latest });
      }
    };
    const onPageShow = (event) => {
      if (!event.persisted) return;
      // Storage events may have been deferred or omitted while cached. Read
      // now so recovery export does not wait for the other writer to close.
      if (!leaseRef.current?.ownsLock) refreshReader();
      acquire();
    };
    const onStorage = (event) => {
      if ((event.key !== STORAGE_KEY && event.key !== null) || leaseRef.current?.ownsLock) return;
      refreshReader();
    };
    acquire();
    window.addEventListener('pagehide', release);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('pagehide', release);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('storage', onStorage);
      release();
    };
  }, [flush, retainUnsaved, exposeReleasedConflicts]);

  useEffect(() => {
    clearTimeout(saveRef.current);
    if (canEdit) saveRef.current = setTimeout(flush, 300);
    return () => clearTimeout(saveRef.current);
  }, [state, canEdit, flush]);

  const resetWorkspace = useCallback(() => {
    if (!leaseRef.current?.ownsLock || recoveryRef.current === null) return;
    const latest = seedState();
    taskDraftsRef.current.clear();
    releasedDraftsRef.current = [];
    setDraftEpoch(value => value + 1);
    recoveryRef.current = null;
    setRecoveryRaw(null);
    latestStateRef.current = latest;
    baseDispatch({ type: 'LOAD_WORKSPACE', payload: latest });
    setSaveFailed(!save(latest));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', !!state.darkMode);
  }, [state.darkMode]);

  const getBucketsForPlan = useCallback((planId) =>
    Object.values(state.buckets).filter(b => b.planId === planId).sort((a, b) => a.order - b.order),
    [state.buckets]);

  const getTasksForBucket = useCallback((bucketId) =>
    Object.values(state.tasks).filter(t => t.bucketId === bucketId && isActive(t)).sort((a, b) => a.order - b.order),
    [state.tasks]);

  const getTasksForPlan = useCallback((planId) =>
    Object.values(state.tasks).filter(t => t.planId === planId && isActive(t)),
    [state.tasks]);

  const getArchivedTasks = useCallback((planId) =>
    Object.values(state.tasks).filter(t => t.archived && (!planId || t.planId === planId)),
    [state.tasks]);

  const getArchivedPlans = useCallback(() =>
    Object.values(state.plans).filter(p => p.archived),
    [state.plans]);

  const applyFilters = useCallback((tasks) => filterTasks(tasks, state.filters), [state.filters]);

  const hasActiveFilters = useCallback(() => {
    const f = state.filters;
    return !!(f.search || f.priorities.length || f.assigneeIds.length || f.labelIds.length ||
              f.dueDateStart || f.dueDateEnd || f.completionStatus !== 'all');
  }, [state.filters]);

  // One pass over all tasks per tasks-change, instead of O(plans × tasks)
  // filtering per sidebar row per render.
  const statsByPlan = useMemo(() => {
    const byPlan = Object.create(null);
    for (const t of Object.values(state.tasks)) (byPlan[t.planId] ||= []).push(t);
    const map = Object.create(null);
    for (const [pid, ts] of Object.entries(byPlan)) map[pid] = computePlanStats(ts);
    return map;
  }, [state.tasks]);

  const getPlanStats = useCallback((planId) => statsByPlan[planId] || ZERO_STATS, [statsByPlan]);

  const getPriorities = useCallback(() =>
    Object.values(state.priorities).sort((a, b) => a.order - b.order),
    [state.priorities]);

  const value = useMemo(
    () => ({ state, dispatch, canUndo, canRedo, saveFailed, canEdit, ownership, recoveryRaw, unsavedWorkspaces, draftEpoch, stageTaskDraft, commitTaskDraft, getWorkspaceSnapshot, resetWorkspace, getBucketsForPlan, getTasksForBucket, getTasksForPlan, getArchivedTasks, getArchivedPlans, getPriorities, applyFilters, hasActiveFilters, getPlanStats }),
    [state, dispatch, canUndo, canRedo, saveFailed, canEdit, ownership, recoveryRaw, unsavedWorkspaces, draftEpoch, stageTaskDraft, commitTaskDraft, getWorkspaceSnapshot, resetWorkspace, getBucketsForPlan, getTasksForBucket, getTasksForPlan, getArchivedTasks, getArchivedPlans, getPriorities, applyFilters, hasActiveFilters, getPlanStats]
  );

  return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>;
}

export function usePlanner() {
  const ctx = useContext(PlannerContext);
  if (!ctx) throw new Error('usePlanner must be used inside PlannerProvider');
  return ctx;
}
