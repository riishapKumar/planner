export function generateId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function getInitials(name) {
  if (!name) return '?';
  return name
    .split(' ')
    .map(w => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

// First priority by display order — the default for new tasks.
export function defaultPriorityId(priorities) {
  return Object.values(priorities || {}).sort((a, b) => a.order - b.order)[0]?.id || 'medium';
}

// Canonical new-task shape. Every creation site uses this so the schema can't
// drift between them (a drifted site was writing legacy `notes: ''` with no
// notesList/recurrence fields).
export function makeTask({ id, planId, bucketId, title, priority, order }) {
  const now = new Date().toISOString();
  return {
    id, planId, bucketId, title,
    description: '', priority,
    startDate: null, dueDate: null,
    assigneeId: null, labelIds: [], checklist: [], notesList: [],
    recurrence: null, recurrenceEnd: null,
    meeting: null,
    completed: false, archived: false,
    order, createdAt: now, updatedAt: now,
  };
}

// Checklist aggregate used by cards, detail, and the Gantt bars.
export function checklistProgress(task) {
  const items = task.checklist || [];
  return { done: items.filter(c => c.completed).length, total: items.length };
}
