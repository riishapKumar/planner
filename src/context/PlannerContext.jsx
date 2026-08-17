import React, { createContext, useContext, useReducer, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { addDays, addMonths, parseISO, format, getDate, setDate, getDaysInMonth } from 'date-fns';
import { generateSeedData } from '../utils/seed';
import { defaultPriorities } from '../utils/colors';

const PlannerContext = createContext(null);
const STORAGE_KEY = 'planner_v1';
export const SCHEMA_VERSION = 4;

export function validateState(obj) {
  if (!obj || typeof obj !== 'object') return false;
  for (const k of ['plans', 'buckets', 'tasks', 'members', 'labels', 'priorities', 'filters']) {
    if (!obj[k] || typeof obj[k] !== 'object') return false;
  }
  return typeof obj.currentView === 'string';
}

// Repair, don't reject. validateState only proves the slices are objects, so a
// hand-edited or truncated backup could still carry a record missing `title`
// or `createdAt` and crash a consumer that assumes a string (the sidebar sorts
// on `createdAt.localeCompare`). Rejecting the file would drop the user to
// seed data and cost them everything; filling the gaps costs them nothing.
// Records without a usable string id are dropped — nothing can address them.
export function normalizeState(state) {
  const now = new Date().toISOString();
  const str = (v, fallback) => (typeof v === 'string' ? v : fallback);
  const arr = (v) => (Array.isArray(v) ? v : []);
  const strArr = (v) => arr(v).filter(x => typeof x === 'string');
  const src = state && typeof state === 'object' ? state : {};

  // The map KEY is the identity, not `record.id`. A record whose id disagrees
  // with its key renders through Object.values() but can never be updated or
  // deleted, because every reducer case looks the entity up by key — so the id
  // is rewritten to match, and a missing id is recovered from the key rather
  // than costing the user the record.
  const records = (slice, fix) => {
    const out = {};
    if (!slice || typeof slice !== 'object') return out;
    for (const [key, r] of Object.entries(slice)) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
      out[key] = fix({ ...r, id: key });
    }
    return out;
  };

  const priorities = records(src.priorities, p => ({
    ...p,
    name: str(p.name, 'Priority'),
    color: str(p.color, '#9ca3af'),
    order: typeof p.order === 'number' ? p.order : 0,
  }));

  const f = src.filters && typeof src.filters === 'object' ? src.filters : {};

  return {
    ...src,
    plans: records(src.plans, p => ({
      ...p,
      name: str(p.name, 'Untitled plan'),
      createdAt: str(p.createdAt, now),
    })),
    buckets: records(src.buckets, b => ({
      ...b,
      name: str(b.name, 'Untitled bucket'),
      order: typeof b.order === 'number' ? b.order : 0,
    })),
    tasks: records(src.tasks, t => ({
      ...t,
      title: str(t.title, 'Untitled task'),
      labelIds: strArr(t.labelIds),
      assigneeIds: strArr(t.assigneeIds),
      // Array contents matter too: the checklist renders per item and the
      // progress helper counts `completed`, so a malformed entry would break
      // the row it appears in.
      checklist: arr(t.checklist)
        .filter(c => c && typeof c === 'object')
        .map((c, i) => ({ ...c, id: str(c.id, `check-${i}`), text: str(c.text, ''), completed: !!c.completed })),
      notesList: arr(t.notesList)
        .filter(n => n && typeof n === 'object')
        .map((n, i) => ({
          ...n,
          id: str(n.id, `note-${i}`),
          text: str(n.text, ''),
          authorName: str(n.authorName, 'Unknown'),
          createdAt: str(n.createdAt, now),
          updatedAt: str(n.updatedAt, now),
        })),
      createdAt: str(t.createdAt, now),
      updatedAt: str(t.updatedAt, now),
    })),
    members: records(src.members, m => ({ ...m, name: str(m.name, 'Unknown member') })),
    labels: records(src.labels, l => ({ ...l, name: str(l.name, 'Label'), color: str(l.color, '#9ca3af') })),
    // Every task carries a priority id and the pickers read this slice, so an
    // empty or unusable one would leave the UI with no priorities at all.
    priorities: Object.keys(priorities).length ? priorities : defaultPriorities(),
    // filters is read directly (`f.labelIds.length`) with no guards, so a null
    // array here crashes the board rather than degrading.
    filters: {
      ...EMPTY_FILTERS,
      ...f,
      search: str(f.search, ''),
      priorities: strArr(f.priorities),
      // `null` is meaningful here — it's the Unassigned filter.
      assigneeIds: arr(f.assigneeIds).filter(x => x === null || typeof x === 'string'),
      labelIds: strArr(f.labelIds),
      dueDateStart: str(f.dueDateStart, null),
      dueDateEnd: str(f.dueDateEnd, null),
      completionStatus: ['all', 'completed', 'incomplete'].includes(f.completionStatus) ? f.completionStatus : 'all',
    },
    currentView: str(src.currentView, 'board'),
    darkMode: !!src.darkMode,
    sidebarCollapsed: !!src.sidebarCollapsed,
    currentPlanId: typeof src.currentPlanId === 'string' ? src.currentPlanId : null,
  };
}

// Forward-migrate a stored wrapper to the current schema. Returns the inner
// state at SCHEMA_VERSION, or null if it can't be migrated. Exported so file
// imports (workspace backups) get the same upgrade path as localStorage loads.
export function migrate(wrapper) {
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
    const tasks = {};
    for (const [id, t] of Object.entries(state.tasks || {})) {
      tasks[id] = t.meeting === undefined ? { ...t, meeting: null } : t;
    }
    state = { ...state, tasks };
    version = 3;
  }
  if (version === 3) {
    // v3 allowed exactly one assignee per task. Widen to a list, preserving the
    // existing person; `null` (unassigned) becomes an empty list. filters carry
    // the same rename so saved/quick filters keep working.
    const tasks = {};
    for (const [id, t] of Object.entries(state.tasks || {})) {
      const { assigneeId, ...rest } = t;
      tasks[id] = { ...rest, assigneeIds: assigneeId ? [assigneeId] : (t.assigneeIds || []) };
    }
    state = { ...state, tasks };
    version = 4;
  }
  // Every entry point that trusts stored data goes through here (localStorage
  // load and workspace file import), so this is the one place to repair it.
  return version === SCHEMA_VERSION ? normalizeState(state) : null;
}

// If stored data exists but can't be used (corrupt JSON, unknown newer version,
// failed validation), preserve it before the seed fallback's debounced save
// would overwrite it. Without this, a load failure silently destroys the
// user's only copy of their data.
function backupUnreadable(raw) {
  try { localStorage.setItem(STORAGE_KEY + '_backup_unreadable', raw); } catch {}
}

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const wrapper = JSON.parse(raw);
    if (!wrapper || typeof wrapper.version !== 'number') { backupUnreadable(raw); return null; }
    const state = migrate(wrapper);
    if (!state || !validateState(state)) { backupUnreadable(raw); return null; }
    return state;
  } catch {
    if (raw) backupUnreadable(raw);
    return null;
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

function init() {
  const stored = load();
  if (stored) return stored;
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
      const { plan, buckets, tasks, members, labels } = action.payload;
      const newBuckets = { ...state.buckets };
      buckets.forEach(b => { newBuckets[b.id] = b; });
      const newTasks = { ...state.tasks };
      tasks.forEach(t => { newTasks[t.id] = t; });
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
  if (merged.currentPlanId && !merged.plans[merged.currentPlanId]) {
    merged.currentPlanId =
      (snapshot.currentPlanId && merged.plans[snapshot.currentPlanId]) ? snapshot.currentPlanId
        : (Object.values(merged.plans).find(p => !p.archived)?.id ?? null);
  }
  return merged;
}

export function undoable(baseReducer) {
  return function (fullState, action) {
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
  const [fullState, dispatch] = useReducer(
    undoable(reducer),
    undefined,
    () => ({ past: [], present: init(), future: [] })
  );
  const { present: state, past, future } = fullState;
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;
  const [saveFailed, setSaveFailed] = useState(false);
  const saveRef = useRef(null);
  const latestStateRef = useRef(state);
  // Synced after commit rather than during render. The only reader is the
  // pagehide/unmount flush, which runs long after effects, so it still sees
  // the newest committed state.
  useEffect(() => { latestStateRef.current = state; });

  useEffect(() => {
    clearTimeout(saveRef.current);
    saveRef.current = setTimeout(() => setSaveFailed(!save(state)), 300);
    return () => clearTimeout(saveRef.current);
  }, [state]);

  // Flush pending edits when the page is hidden/closed (pagehide covers tab
  // close, navigation, and mobile backgrounding) and on unmount, so the 300ms
  // debounce window can't drop the user's last action.
  useEffect(() => {
    const flush = () => { clearTimeout(saveRef.current); save(latestStateRef.current); };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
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
    const byPlan = {};
    for (const t of Object.values(state.tasks)) (byPlan[t.planId] ||= []).push(t);
    const map = {};
    for (const [pid, ts] of Object.entries(byPlan)) map[pid] = computePlanStats(ts);
    return map;
  }, [state.tasks]);

  const getPlanStats = useCallback((planId) => statsByPlan[planId] || ZERO_STATS, [statsByPlan]);

  const getPriorities = useCallback(() =>
    Object.values(state.priorities).sort((a, b) => a.order - b.order),
    [state.priorities]);

  const value = useMemo(
    () => ({ state, dispatch, canUndo, canRedo, saveFailed, getBucketsForPlan, getTasksForBucket, getTasksForPlan, getArchivedTasks, getArchivedPlans, getPriorities, applyFilters, hasActiveFilters, getPlanStats }),
    [state, dispatch, canUndo, canRedo, saveFailed, getBucketsForPlan, getTasksForBucket, getTasksForPlan, getArchivedTasks, getArchivedPlans, getPriorities, applyFilters, hasActiveFilters, getPlanStats]
  );

  return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>;
}

export function usePlanner() {
  const ctx = useContext(PlannerContext);
  if (!ctx) throw new Error('usePlanner must be used inside PlannerProvider');
  return ctx;
}
