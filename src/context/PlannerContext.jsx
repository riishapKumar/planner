import React, { createContext, useContext, useReducer, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { format } from 'date-fns';
import { generateSeedData } from '../utils/seed';
import { defaultPriorities } from '../utils/colors';
import { normalizeState } from './normalize';
import { createWorkspaceLease } from '../utils/workspaceLease';
import { rememberWorkspace } from '../utils/storage';
import { createWorkspaceRepository, JOURNAL_PREFIX, WORKSPACE_NOTICE, LEGACY_WORKSPACE_KEY } from '../utils/workspaceRepository';
import { stageTextDraft, mergeTextDrafts, recoveryDraftSnapshot, releasedDraftConflicts } from '../utils/taskDrafts';
import { completeTaskEntries, migrateRecurrenceV5 } from '../utils/recurrence';
import { createWorkspaceToken } from '../utils/workspaceToken';

// Re-exported so existing importers (tests, migrate callers) keep working after
// the two-pass implementation moved into its own module.
export { normalizeState };

const PlannerContext = createContext(null);
// v5 changed the canonical shape in two ways, both of which a v4 reader would
// mishandle rather than merely ignore — which is why this is a version bump and
// not a silent tightening:
//   • plans/buckets may carry `recovered: true`, marking a container the
//     normalizer generated. Without it, a v4 reader can't tell a generated
//     container from a user's own plan and would create duplicates.
//   • `meeting.start` is now nullable, representing a meeting whose date could
//     not be recovered. A v4 reader assumes a start exists.
// v6 records whether each occurrence has already evaluated its repeat rule.
export const SCHEMA_VERSION = 6;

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
  if (version === 5) {
    state = migrateRecurrenceV5(state);
    version = 6;
  }
  // Every entry point that trusts stored data goes through here (localStorage
  // load and workspace file import), so this is the one place to repair it.
  // `now` is threaded from the load/import boundary so one repair uses a single
  // reference instant and the result is reproducible.
  return version === SCHEMA_VERSION ? normalizeState(state, { now }) : null;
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
  // Startup/reset must publish the same canonical shape later reads return;
  // otherwise harmless repair fields look like a conflicting recovery copy.
  return normalizeState({ ...seed.state, currentPlanId: seed.firstPlanId }, { now: new Date().toISOString() });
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
      const entries = completeTaskEntries(task, nextId, now, state.tasks);
      return entries ? { ...state, tasks: { ...state.tasks, ...entries } } : state;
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
        const entries = completeTaskEntries(task, nextId, now, tasks);
        if (!entries) return;
        // Canonical IDs may be '__proto__'; preserve them as own data keys.
        Object.defineProperties(tasks, Object.getOwnPropertyDescriptors(entries));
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

export function createPlannerRepository(options = {}) {
  return createWorkspaceRepository({
    parseWrapper: wrapper => {
      const state = migrate(wrapper, { now: new Date().toISOString() });
      return state && validateState(state) ? { version: SCHEMA_VERSION, state } : null;
    },
    seedWrapper: () => ({ version: SCHEMA_VERSION, state: seedState() }),
    ...options,
  });
}

const sameValue = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
};
const sameContent = (a, b) => ['plans', 'buckets', 'tasks', 'members', 'labels', 'priorities'].every(key => sameValue(a[key], b[key]));

export function PlannerProvider({ children }) {
  // Initial render is a non-editable shell. Never prime a legacy storage cache
  // and subsequently mistake those bytes for a fresh ownership read.
  const [historyReducer] = useState(() => undoable(reducer));
  const [fullState, publishState] = useReducer((_previous, computed) => computed, null, () => ({ past: [], present: normalizeState({}), future: [] }));
  const fullStateRef = useRef(fullState);
  const { present: state, past, future } = fullState;
  const canUndo = past.length > 0;
  const canRedo = future.length > 0;
  const [saveFailed, setSaveFailed] = useState(false);
  const [hasWorkspaceSnapshot, setHasWorkspaceSnapshot] = useState(false);
  const hasWorkspaceSnapshotRef = useRef(false);
  const [ownership, setOwnership] = useState('pending');
  const [canReset, setCanReset] = useState(false);
  const [storageProblem, setStorageProblem] = useState(null);
  const [pendingPredecessor, setPendingPredecessor] = useState(null);
  const [recoveryRaw, setRecoveryRaw] = useState(null);
  const [recoveryCopies, setRecoveryCopies] = useState([]);
  const memoryCopyIdRef = useRef(0);
  const dismissedRecoveryIdsRef = useRef(new Set());
  // Preserve the existing snapshot-only seam for editor/backup consumers.
  const unsavedWorkspaces = useMemo(() => recoveryCopies.filter(copy => copy.snapshot).map(copy => copy.snapshot), [recoveryCopies]);
  const [draftEpoch, setDraftEpoch] = useState(0);
  const taskDraftsRef = useRef(new Map());
  const releasedDraftsRef = useRef([]);
  const leaseRef = useRef(null);
  const sessionRef = useRef(null);
  const predecessorRef = useRef(null);
  const blockedRef = useRef(false);
  const recoveryRef = useRef(null);
  const latestStateRef = useRef(state);
  const acquiredStateRef = useRef(state);
  const headRevisionRef = useRef(null);
  const sequenceRef = useRef(0);
  const dirtyRef = useRef(false);
  const saveRef = useRef(null);
  const savingRef = useRef(null);
  const queuedSaveRef = useRef(false);
  const checkpointQueueRef = useRef(null);
  const checkpointRunRef = useRef(null);
  const checkpointQueuedRef = useRef(false);
  const checkpointResultRef = useRef({ token: null, sequence: -1 });
  const failuresRef = useRef({ checkpoint: false, commit: false });
  const bootstrapRef = useRef(null);
  const [repository] = useState(() => createPlannerRepository({ onUnavailable: message => {
    blockedRef.current = true;
    setStorageProblem(message);
    setOwnership('unavailable');
    setSaveFailed(true);
  } }));
  const liveWriter = useCallback(() => !!leaseRef.current?.ownsLock && !!sessionRef.current && !blockedRef.current && recoveryRef.current === null, []);
  const updateSaveFailure = useCallback(() => setSaveFailed(failuresRef.current.checkpoint || failuresRef.current.commit), []);
  const retainUnsaved = useCallback(snapshot => {
    const id = `memory:${++memoryCopyIdRef.current}`;
    setRecoveryCopies(previous => previous.some(copy => copy.snapshot && sameContent(copy.snapshot, snapshot)) ? previous : [...previous, { id, snapshot, durable: false }]);
  }, []);
  const adoptRecoveries = useCallback((rows, currentSnapshot = latestStateRef.current) => {
    const copies = [];
    for (const row of rows || []) {
      if (row.dismissed || dismissedRecoveryIdsRef.current.has(row.id) || row.kind === 'legacy-source') continue;
      const candidates = [row.wrapper];
      if (row.raw) {
        try { const parsed = JSON.parse(row.raw); candidates.push(parsed.wrapper || parsed); } catch {}
      }
      let snapshot = null;
      for (const wrapper of candidates) {
        const recovered = wrapper && migrate(wrapper, { now: new Date().toISOString() });
        if (recovered) { snapshot = recovered; break; }
      }
      if (snapshot && currentSnapshot && sameContent(snapshot, currentSnapshot)) continue;
      if (!snapshot && !row.raw) continue;
      const duplicate = copies.find(copy => snapshot && copy.snapshot ? sameContent(copy.snapshot, snapshot) : !snapshot && !copy.snapshot && copy.raw === row.raw);
      if (duplicate) duplicate.sourceIds.push(row.id);
      else copies.push({ id: row.id, sourceIds: [row.id], snapshot, raw: row.raw, durable: true });
    }
    setRecoveryCopies(previous => {
      const memory = previous.filter(copy => !copy.durable && (!currentSnapshot || !sameContent(copy.snapshot, currentSnapshot)) && !copies.some(stored => stored.snapshot && sameContent(stored.snapshot, copy.snapshot)));
      return [...memory, ...copies];
    });
  }, []);
  const dismissRecoveryCopy = useCallback(async id => {
    const copy = recoveryCopies.find(value => value.id === id);
    if (!copy) return true;
    try {
      if (copy.durable) {
        for (const sourceId of copy.sourceIds) {
          await repository.dismissRecovery(sourceId);
          dismissedRecoveryIdsRef.current.add(sourceId);
        }
      }
      setRecoveryCopies(previous => previous.filter(value => value.id !== id && !value.sourceIds?.every(sourceId => dismissedRecoveryIdsRef.current.has(sourceId))));
      return true;
    } catch { return false; }
  }, [repository, recoveryCopies]);
  const exposeReleasedConflicts = useCallback((latest, final = false) => {
    releasedDraftsRef.current = releasedDraftsRef.current.filter(candidate => {
      if (latest === null || (candidate.whole ? !sameContent(candidate.snapshot, latest) : releasedDraftConflicts(candidate, latest))) {
        retainUnsaved(candidate.snapshot);
        return false;
      }
      return !final;
    });
  }, [retainUnsaved]);
  const getWorkspaceSnapshot = useCallback(() => {
    if (!hasWorkspaceSnapshotRef.current) return null;
    const { snapshot, conflicts } = mergeTextDrafts(latestStateRef.current, taskDraftsRef.current.values());
    for (const entry of conflicts) {
      retainUnsaved(recoveryDraftSnapshot(entry));
      taskDraftsRef.current.delete(entry.taskId);
    }
    if (conflicts.length) setDraftEpoch(value => value + 1);
    rememberWorkspace(snapshot);
    // Imports, undo and focused input can make an earlier copy current without
    // a cross-tab notification. Do not keep offering that same content again.
    setRecoveryCopies(previous => {
      const different = previous.filter(copy => !copy.snapshot || !sameContent(copy.snapshot, snapshot));
      return different.length === previous.length ? previous : different;
    });
    return snapshot;
  }, [retainUnsaved]);
  const checkpoint = useCallback(function scheduleCheckpoint() {
    if (!liveWriter()) return;
    const session = sessionRef.current;
    if (checkpointRunRef.current?.token === session.token) { checkpointQueuedRef.current = true; return; }
    if (checkpointQueueRef.current?.token === session.token) return;
    const queued = { token: session.token };
    checkpointQueueRef.current = queued;
    // Coalesce synchronous input bursts and keep only one checkpoint in flight.
    // Snapshots use IDB structured cloning, not per-keystroke localStorage JSON.
    Promise.resolve().then(() => {
      if (checkpointQueueRef.current !== queued || sessionRef.current?.token !== session.token || !liveWriter()) return;
      checkpointQueueRef.current = null;
      const sequence = sequenceRef.current;
      const run = { token: session.token, sequence };
      checkpointRunRef.current = run;
      checkpointQueuedRef.current = false;
      const wrapper = { version: SCHEMA_VERSION, state: getWorkspaceSnapshot() };
      const settled = failed => {
        if (sessionRef.current?.token !== session.token || sequence < checkpointResultRef.current.sequence) return;
        checkpointResultRef.current = { token: session.token, sequence };
        failuresRef.current.checkpoint = failed;
        updateSaveFailure();
      };
      return repository.checkpoint({ session, sequence, wrapper }).then(() => settled(false), () => settled(true)).finally(() => {
        if (checkpointRunRef.current !== run) return;
        checkpointRunRef.current = null;
        if (sessionRef.current?.token === session.token && liveWriter() && checkpointQueuedRef.current && sequenceRef.current > sequence) scheduleCheckpoint();
      });
    });
  }, [repository, liveWriter, getWorkspaceSnapshot, updateSaveFailure]);
  const markMutation = useCallback(() => {
    sequenceRef.current += 1;
    dirtyRef.current = true;
    checkpoint();
  }, [checkpoint]);
  const applyAction = useCallback((action, local = false) => {
    // Compute history and timestamps ONCE, then publish the exact projection.
    // Lifecycle capture cannot lag a queued import/delete/undo React render.
    const previous = fullStateRef.current;
    const next = historyReducer(previous, action);
    if (next === previous) return false;
    fullStateRef.current = next;
    latestStateRef.current = next.present;
    if (local && next.present !== previous.present) markMutation();
    publishState(next);
    return true;
  }, [historyReducer, markMutation]);
  useEffect(() => {
    // Only acknowledge overlays. Never overwrite a newer imperative projection
    // with a delayed effect from an older React commit.
    for (const entry of taskDraftsRef.current.values()) {
      const task = latestStateRef.current.tasks[entry.taskId];
      if (task && Object.entries(entry.values).every(([field, value]) => (task[field] ?? '') === value)) taskDraftsRef.current.delete(entry.taskId);
    }
    getWorkspaceSnapshot();
  }, [state, getWorkspaceSnapshot]);
  const canEdit = ownership === 'writer' && recoveryRaw === null && storageProblem === null;
  const commitTaskDraft = useCallback(taskId => {
    if (!liveWriter()) return;
    const entry = taskDraftsRef.current.get(taskId);
    if (!entry || entry.committing) return;
    const current = latestStateRef.current.tasks[taskId];
    if (mergeTextDrafts(latestStateRef.current, [entry]).conflicts.length) { getWorkspaceSnapshot(); return; }
    const lastPending = entry.pendingCommits.at(-1);
    const fields = Object.fromEntries(Object.entries(entry.values).filter(([field, value]) => (current[field] ?? '') !== value || (lastPending && field in lastPending && lastPending[field] !== value)));
    if (!Object.keys(fields).length) { taskDraftsRef.current.delete(taskId); return; }
    entry.committing = true;
    entry.pendingCommits.push({ ...entry.values });
    applyAction({ type: 'UPDATE_TASK', payload: { id: taskId, ...fields } }, true);
  }, [applyAction, liveWriter, getWorkspaceSnapshot]);
  const dispatch = useCallback(action => {
    if (!liveWriter()) return;
    if (['UNDO', 'REDO', 'IMPORT_STATE', 'DELETE_TASK', 'DELETE_BUCKET', 'DELETE_PLAN'].includes(action.type)) {
      for (const id of taskDraftsRef.current.keys()) commitTaskDraft(id);
      taskDraftsRef.current.clear();
      setDraftEpoch(value => value + 1);
    }
    applyAction(action, true);
  }, [applyAction, commitTaskDraft, liveWriter]);
  const flush = useCallback(function persist() {
    clearTimeout(saveRef.current);
    if (!liveWriter() || !dirtyRef.current) return Promise.resolve(null);
    if (savingRef.current) { queuedSaveRef.current = true; return savingRef.current; }
    const session = sessionRef.current;
    const sequence = sequenceRef.current;
    const snapshot = getWorkspaceSnapshot();
    queuedSaveRef.current = false;
    const pending = repository.commit({ session, sequence, expectedHeadRevision: headRevisionRef.current, wrapper: { version: SCHEMA_VERSION, state: snapshot } }).then(result => {
      if (sessionRef.current?.token !== session.token) return result;
      headRevisionRef.current = result.revision;
      dirtyRef.current = sequenceRef.current > sequence;
      failuresRef.current.commit = false;
      // A transaction acknowledgement covers only its captured sequence.
      if (sequence >= checkpointResultRef.current.sequence) {
        checkpointResultRef.current = { token: session.token, sequence };
        failuresRef.current.checkpoint = false;
      }
      updateSaveFailure();
      return result;
    }).catch(error => {
      if (sessionRef.current?.token === session.token) {
        failuresRef.current.commit = true;
        updateSaveFailure();
        console.error('Planner: failed to save transactional workspace', error);
      }
      return null;
    }).finally(() => {
      if (savingRef.current !== pending) return;
      savingRef.current = null;
      if (sessionRef.current?.token === session.token && liveWriter() && dirtyRef.current && (queuedSaveRef.current || sequenceRef.current > sequence)) saveRef.current = setTimeout(persist, 300);
    });
    savingRef.current = pending;
    return pending;
  }, [repository, liveWriter, getWorkspaceSnapshot, updateSaveFailure]);
  const stageTaskDraft = useCallback((taskId, field, value) => {
    if (!liveWriter()) return false;
    if (!stageTextDraft(taskDraftsRef.current, latestStateRef.current, taskId, field, value, new Date().toISOString())) return false;
    markMutation();
    clearTimeout(saveRef.current);
    saveRef.current = setTimeout(flush, 300);
    return true;
  }, [liveWriter, markMutation, flush]);

  useEffect(() => {
    let epoch = 0;
    let disposed = false;
    let bootstrapRun = null;
    let queuedHint;
    let released = true;
    let waitedForOwner = false;
    const current = expected => !disposed && epoch === expected && !!leaseRef.current?.ownsLock;
    const applyResult = (result, expected) => {
      if (!current(expected)) {
        if (result.status === 'ready') repository.finishSync({ session: result.session, sequence: 0, wrapper: result.wrapper });
        return;
      }
      adoptRecoveries(result.recoveries, result.wrapper?.state);
      if (!result.wrapper) exposeReleasedConflicts(null);
      if (result.wrapper) {
        hasWorkspaceSnapshotRef.current = true; setHasWorkspaceSnapshot(true);
        exposeReleasedConflicts(result.wrapper.state, result.status === 'ready');
        taskDraftsRef.current.clear();
        setDraftEpoch(value => value + 1);
        applyAction({ type: 'LOAD_WORKSPACE', payload: result.wrapper.state });
      }
      if (result.status === 'ready') {
        sessionRef.current = result.session;
        headRevisionRef.current = result.headRevision;
        acquiredStateRef.current = result.wrapper.state;
        sequenceRef.current = 0; dirtyRef.current = false;
        checkpointResultRef.current = { token: result.session.token, sequence: 0 };
        blockedRef.current = false; recoveryRef.current = null; predecessorRef.current = null;
        setRecoveryRaw(null); setStorageProblem(null); setPendingPredecessor(null);
        failuresRef.current = { checkpoint: false, commit: false }; setSaveFailed(false);
        setOwnership('writer');
        checkpoint();
      } else {
        sessionRef.current = null;
        predecessorRef.current = result.predecessor || null;
        setPendingPredecessor(result.predecessor || null);
        blockedRef.current = true;
        recoveryRef.current = result.status === 'recovery' ? result.raw ?? null : null;
        setRecoveryRaw(recoveryRef.current);
        setStorageProblem(result.reason || 'Browser storage could not be verified. Export your data and reload.');
        setSaveFailed(result.status === 'unavailable');
        setOwnership(result.status === 'predecessor-pending' ? 'recovering' : 'unavailable');
      }
    };
    const bootstrap = async hint => {
      if (hint) queuedHint = hint;
      if (bootstrapRun?.epoch === epoch || sessionRef.current || !leaseRef.current?.ownsLock || disposed) return;
      const expected = epoch;
      const run = { epoch: expected };
      bootstrapRun = run;
      const journalHint = queuedHint; queuedHint = null;
      try {
        const result = await repository.acquire({ token: createWorkspaceToken(), isCurrent: () => current(expected), journalHint, allowLegacyInitialization: !waitedForOwner });
        applyResult(result, expected);
      } catch (error) {
        if (current(expected)) {
          exposeReleasedConflicts(null);
          blockedRef.current = true;
          setStorageProblem(error.message || 'Browser storage is unavailable. Export your data and reload.');
          setSaveFailed(true); setOwnership('unavailable');
        }
      } finally {
        if (bootstrapRun === run) bootstrapRun = null;
        if (queuedHint && current(expected) && !sessionRef.current) void bootstrap();
      }
    };
    bootstrapRef.current = bootstrap;
    const readerRefresh = async () => {
      const expected = epoch;
      try {
        const loaded = await repository.read();
        if (disposed || epoch !== expected || leaseRef.current?.ownsLock) return;
        adoptRecoveries(loaded.recoveries, loaded.wrapper?.state);
        if (loaded.wrapper) {
          hasWorkspaceSnapshotRef.current = true; setHasWorkspaceSnapshot(true);
          recoveryRef.current = null; setRecoveryRaw(null); setStorageProblem(null); setSaveFailed(false);
          exposeReleasedConflicts(loaded.wrapper.state);
          applyAction({ type: 'LOAD_WORKSPACE', payload: loaded.wrapper.state });
        }
        if (!loaded.wrapper) exposeReleasedConflicts(null);
        if (loaded.status === 'recovery') setStorageProblem('Stored workspace records need recovery. Export stored data and reload.');
      } catch {
        if (!disposed && epoch === expected && !leaseRef.current?.ownsLock) {
          exposeReleasedConflicts(null); setSaveFailed(true);
          setStorageProblem('Browser storage is unavailable. Your current in-memory workspace can still be exported.');
        }
      }
    };
    const acquire = () => {
      // pageshow and visibilitychange may both fire for the same restoration.
      if (disposed || !released) return;
      released = false;
      ++epoch;
      sessionRef.current = null; predecessorRef.current = null;
      leaseRef.current?.release();
      setOwnership('pending');
      leaseRef.current = createWorkspaceLease({
        onAcquire: async () => { await Promise.resolve(); setCanReset(true); await bootstrap(); },
        onStatus: status => {
          if (status === 'writer') { if (sessionRef.current && !blockedRef.current) setOwnership('writer'); }
          else { if (status === 'readonly') waitedForOwner = true; setOwnership(status); if (status === 'readonly' || status === 'unsupported' || status === 'unavailable') void readerRefresh(); }
        },
      });
    };
    const release = () => {
      // A hidden tab may then receive pagehide/unmount. Do not abort the final
      // already-created IDB transaction on the second lifecycle notification.
      if (released) return;
      released = true;
      clearTimeout(saveRef.current);
      checkpointQueueRef.current = null;
      checkpointRunRef.current = null;
      checkpointQueuedRef.current = false;
      ++epoch;
      const session = sessionRef.current;
      if (session && leaseRef.current?.ownsLock) {
        const snapshot = getWorkspaceSnapshot();
        const fields = Array.from(taskDraftsRef.current.values(), entry => ({ taskId: entry.taskId, values: { ...entry.values } }));
        const whole = !sameContent(snapshot, acquiredStateRef.current);
        if (fields.length || whole) releasedDraftsRef.current.push({ snapshot, fields, whole });
        const saved = repository.finishSync({ session, sequence: sequenceRef.current, wrapper: { version: SCHEMA_VERSION, state: snapshot } });
        // The sync bridge is optional. IDB remains authoritative when the
        // legacy source already occupies localStorage or storage is denied.
        if (!saved.ok && !saved.optional) { retainUnsaved(snapshot); setSaveFailed(true); }
      } else repository.close();
      sessionRef.current = null;
      savingRef.current = null;
      taskDraftsRef.current.clear();
      setDraftEpoch(value => value + 1);
      leaseRef.current?.release();
      setCanReset(false);
      setOwnership('pending');
    };
    const onPageShow = event => { if (event.persisted) { if (!leaseRef.current?.ownsLock) void readerRefresh(); acquire(); } };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') release();
      else acquire();
    };
    const onStorage = event => {
      if (event.key?.startsWith(JOURNAL_PREFIX)) {
        const hint = { key: event.key, raw: event.newValue };
        queuedHint = hint;
        if (leaseRef.current?.ownsLock && !sessionRef.current) void bootstrap(hint);
        else void repository.archiveJournal(hint).then(() => leaseRef.current?.ownsLock ? repository.read().then(value => adoptRecoveries(value.recoveries, getWorkspaceSnapshot())) : readerRefresh()).catch(() => {});
      } else if (event.key === WORKSPACE_NOTICE) {
        if (!leaseRef.current?.ownsLock) void readerRefresh();
      } else if (event.key === LEGACY_WORKSPACE_KEY && event.newValue !== null) {
        // An old protocol client can no longer replace IDB canonical content.
        void repository.archiveLegacy(event.newValue).then(() => repository.read()).then(value => adoptRecoveries(value.recoveries, getWorkspaceSnapshot())).catch(() => {});
      }
    };
    acquire();
    window.addEventListener('pagehide', release);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      window.removeEventListener('pagehide', release);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      bootstrapRef.current = null;
      release();
    };
  }, [repository, applyAction, checkpoint, getWorkspaceSnapshot, adoptRecoveries, exposeReleasedConflicts, retainUnsaved]);
  useEffect(() => {
    clearTimeout(saveRef.current);
    if (canEdit && dirtyRef.current) saveRef.current = setTimeout(flush, 300);
    return () => clearTimeout(saveRef.current);
  }, [state, canEdit, flush]);
  const recoverInterruptedWorkspace = useCallback(async () => {
    if (!leaseRef.current?.ownsLock || !predecessorRef.current) return false;
    try {
      await repository.resolveInterrupted({ predecessor: predecessorRef.current });
      await bootstrapRef.current?.();
      return true;
    } catch (error) { setStorageProblem(error.message); return false; }
  }, [repository]);
  const exportStoredWorkspace = useCallback(() => repository.exportStored(), [repository]);
  const resetWorkspace = useCallback(async () => {
    if (!leaseRef.current?.ownsLock) return false;
    blockedRef.current = true;
    sessionRef.current = null;
    try {
      const result = await repository.reset();
      hasWorkspaceSnapshotRef.current = true; setHasWorkspaceSnapshot(true);
      taskDraftsRef.current.clear(); setDraftEpoch(value => value + 1);
      applyAction({ type: 'LOAD_WORKSPACE', payload: result.wrapper.state });
      recoveryRef.current = null; setRecoveryRaw(null);
      await bootstrapRef.current?.();
      return true;
    } catch (error) { setStorageProblem(error.message); setSaveFailed(true); return false; }
  }, [repository, applyAction]);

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
    () => ({ state, dispatch, canUndo, canRedo, saveFailed, hasWorkspaceSnapshot, canEdit, canReset, ownership, recoveryRaw, storageProblem, pendingPredecessor, recoverInterruptedWorkspace, exportStoredWorkspace, unsavedWorkspaces, recoveryCopies, dismissRecoveryCopy, draftEpoch, stageTaskDraft, commitTaskDraft, getWorkspaceSnapshot, resetWorkspace, getBucketsForPlan, getTasksForBucket, getTasksForPlan, getArchivedTasks, getArchivedPlans, getPriorities, applyFilters, hasActiveFilters, getPlanStats }),
    [state, dispatch, canUndo, canRedo, saveFailed, hasWorkspaceSnapshot, canEdit, canReset, ownership, recoveryRaw, storageProblem, pendingPredecessor, recoverInterruptedWorkspace, exportStoredWorkspace, unsavedWorkspaces, recoveryCopies, dismissRecoveryCopy, draftEpoch, stageTaskDraft, commitTaskDraft, getWorkspaceSnapshot, resetWorkspace, getBucketsForPlan, getTasksForBucket, getTasksForPlan, getArchivedTasks, getArchivedPlans, getPriorities, applyFilters, hasActiveFilters, getPlanStats]
  );

  return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>;
}

export function usePlanner() {
  const ctx = useContext(PlannerContext);
  if (!ctx) throw new Error('usePlanner must be used inside PlannerProvider');
  return ctx;
}
