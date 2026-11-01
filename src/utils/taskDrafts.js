const TEXT_FIELDS = new Set(['title', 'description']);
const text = value => value ?? '';

// Drafts stay outside persisted state/history. Only canonical task fields are
// materialized when a snapshot is saved, exported, or committed on blur.
export function stageTextDraft(drafts, state, taskId, field, value, now) {
  if (!TEXT_FIELDS.has(field) || typeof value !== 'string' || !state.tasks[taskId]) return false;
  let entry = drafts.get(taskId);
  if (!entry) {
    entry = { taskId, baseState: state, baseTask: state.tasks[taskId], values: {}, updatedAt: now, committing: false, pendingCommits: [] };
    drafts.set(taskId, entry);
  }
  entry.values[field] = value;
  entry.updatedAt = now;
  entry.committing = false;
  return true;
}

export function recoveryDraftSnapshot(entry) {
  return {
    ...entry.baseState,
    tasks: {
      ...entry.baseState.tasks,
      [entry.taskId]: { ...entry.baseTask, ...entry.values, updatedAt: entry.updatedAt },
    },
  };
}

export function mergeTextDrafts(state, entries) {
  let tasks = state.tasks;
  const conflicts = [];
  for (const entry of entries) {
    const current = tasks[entry.taskId];
    if (!current || Object.entries(entry.values).some(([field, value]) =>
      text(current[field]) !== text(entry.baseTask[field]) && text(current[field]) !== value &&
      !entry.pendingCommits?.some(pending => text(current[field]) === pending[field]))) {
      conflicts.push(entry);
      continue;
    }
    if (!Object.entries(entry.values).some(([field, value]) => text(current[field]) !== value)) continue;
    if (tasks === state.tasks) tasks = { ...tasks };
    tasks[entry.taskId] = { ...current, ...entry.values, updatedAt: entry.updatedAt };
  }
  return { snapshot: tasks === state.tasks ? state : { ...state, tasks }, conflicts };
}

export function releasedDraftConflicts(candidate, currentState) {
  return candidate.fields.some(({ taskId, values }) => {
    const task = currentState.tasks[taskId];
    return !task || Object.entries(values).some(([field, value]) => text(task[field]) !== value);
  });
}
