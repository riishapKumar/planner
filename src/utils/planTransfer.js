import { format } from 'date-fns';
import { SCHEMA_VERSION } from '../context/PlannerContext';
import { normalizeState } from '../context/normalize';
import { migrateRecurrenceV5 } from './recurrence';

// Per-plan transfer format. Distinct from the whole-workspace backup wrapper.
// Shape: { type: 'planner-plan', version, plan, buckets[], tasks[], members[], labels[], priorities?[] }
// members[]/labels[] contain ONLY the records referenced by the plan's tasks.

export function buildPlanBundle(state, planId) {
  const plan = state.plans[planId];
  const buckets = Object.values(state.buckets).filter(b => b.planId === planId);
  // Include archived tasks — archive is reversible, so they must travel with the
  // plan (the imported copy preserves archived state) rather than being dropped.
  const tasks = Object.values(state.tasks).filter(t => t.planId === planId);
  const memberIds = new Set(tasks.flatMap(t => [...(t.assigneeIds || []), ...(t.meeting?.attendeeIds || [])]).filter(Boolean));
  const labelIds = new Set(tasks.flatMap(t => t.labelIds || []));
  const members = Object.values(state.members).filter(m => memberIds.has(m.id));
  const labels = Object.values(state.labels).filter(l => labelIds.has(l.id));
  const priorityIds = new Set(tasks.map(t => t.priority));
  const priorities = Object.values(state.priorities || {}).filter(p => priorityIds.has(p.id));
  return { type: 'planner-plan', version: SCHEMA_VERSION, plan, buckets, tasks, members, labels, priorities };
}

// Structural + type/version validation. Returns true only for a fully valid bundle.
export function validatePlanBundle(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (obj.type !== 'planner-plan') return false;
  // Plan bundles are shape-stable across schema versions so far — accept any
  // version we understand rather than rejecting older exports.
  if (!Number.isInteger(obj.version) || obj.version < 1 || obj.version > SCHEMA_VERSION) return false;
  if (!obj.plan || typeof obj.plan !== 'object') return false;
  if (!Array.isArray(obj.buckets)) return false;
  if (!Array.isArray(obj.tasks)) return false;
  if (!Array.isArray(obj.members)) return false;
  if (!Array.isArray(obj.labels)) return false;
  if (obj.priorities !== undefined && !Array.isArray(obj.priorities)) return false;
  // Record-level checks: a valid container can still hold records that crash
  // the app later (Sidebar sorts plans by createdAt, search lowercases task
  // titles) — require the identity fields downstream code dereferences.
  const hasId = (r) => !!r && typeof r === 'object' && !Array.isArray(r) && typeof r.id === 'string' && r.id.length > 0;
  if (!hasId(obj.plan) || typeof obj.plan.name !== 'string' || !obj.plan.name) return false;
  if (!obj.buckets.every(b => hasId(b) && typeof b.name === 'string')) return false;
  if (!obj.tasks.every(t => hasId(t) && typeof t.title === 'string')) return false;
  if (!obj.members.every(hasId)) return false;
  if (!obj.labels.every(hasId)) return false;
  if (obj.priorities && !obj.priorities.every(hasId)) return false;
  for (const records of [obj.buckets, obj.tasks, obj.members, obj.labels, obj.priorities || []]) {
    if (new Set(records.map(record => record.id)).size !== records.length) return false;
  }
  return true;
}

// Pure transform: regenerate every id and rewire all internal references so the
// imported plan is a fresh, independent copy. `generateId` is injected for testability.
export function transformPlanBundle(bundle, generateId) {
  const newPlanId = generateId();
  const now = new Date().toISOString();
  const sourcePlanId = bundle.plan.id;
  const sourceBuckets = bundle.buckets.map(b => ({ ...b, planId: sourcePlanId }));
  // Preserve the established per-plan orphan policy: first real bucket, or a
  // generated Imported bucket. Do this before shared normalization so every
  // task stays on the copied plan rather than a separate recovery plan.
  if (!sourceBuckets.length && bundle.tasks.length) sourceBuckets.push({ id: '__imported_bucket__', name: 'Imported', planId: sourcePlanId, order: 0 });
  const bucketIds = new Set(sourceBuckets.map(b => b.id));
  const sourceTasks = bundle.tasks.map(t => ({ ...t, planId: sourcePlanId, bucketId: bucketIds.has(t.bucketId) ? t.bucketId : sourceBuckets[0]?.id }));
  const keyed = records => Object.fromEntries(records.map(record => [record.id, record]));
  const bundledPriorities = Array.isArray(bundle.priorities) && bundle.priorities.length > 0;
  const sourceState = {
    plans: { [sourcePlanId]: bundle.plan }, buckets: keyed(sourceBuckets), tasks: keyed(sourceTasks),
    members: keyed(bundle.members), labels: keyed(bundle.labels),
    priorities: bundledPriorities ? keyed(bundle.priorities) : undefined,
    currentPlanId: sourcePlanId, currentView: 'board', filters: {},
  };
  const canonical = normalizeState(bundle.version < 6 ? migrateRecurrenceV5(sourceState) : sourceState, { now });

  const idMap = records => new Map(Object.values(records).map(record => [record.id, generateId()]));
  const bucketIdMap = idMap(canonical.buckets);
  const memberIdMap = idMap(canonical.members);
  const labelIdMap = idMap(canonical.labels);
  const priorityIdMap = bundledPriorities ? idMap(canonical.priorities) : new Map();
  const plan = { ...canonical.plans[sourcePlanId], id: newPlanId };
  const buckets = Object.values(canonical.buckets).map(b => ({ ...b, id: bucketIdMap.get(b.id), planId: newPlanId }));
  const originals = new Map(bundle.tasks.map(t => [t.id, t]));
  const tasks = Object.values(canonical.tasks).map(t => ({
    ...t, id: generateId(), planId: newPlanId, bucketId: bucketIdMap.get(t.bucketId),
    // Older exports have no priority metadata. Preserve a usable legacy key;
    // IMPORT_PLAN resolves it against the destination rather than leaving a
    // dangling key that silently changes at the next reload.
    priority: bundledPriorities ? priorityIdMap.get(t.priority) : (typeof originals.get(t.id)?.priority === 'string' ? originals.get(t.id).priority : t.priority),
    assigneeIds: t.assigneeIds.map(id => memberIdMap.get(id)).filter(Boolean),
    labelIds: t.labelIds.map(id => labelIdMap.get(id)).filter(Boolean),
    meeting: t.meeting ? { ...t.meeting, attendeeIds: t.meeting.attendeeIds.map(id => memberIdMap.get(id)).filter(Boolean) } : null,
  }));
  const members = Object.values(canonical.members).map(m => ({ ...m, id: memberIdMap.get(m.id) }));
  const labels = Object.values(canonical.labels).map(l => ({ ...l, id: labelIdMap.get(l.id) }));
  const priorities = bundledPriorities ? Object.values(canonical.priorities).map(p => ({ ...p, id: priorityIdMap.get(p.id) })) : [];
  return { plan, buckets, tasks, members, labels, priorities };
}

export function downloadPlanBundle(bundle, planName) {
  const safe = (planName || 'plan').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'plan';
  const payload = JSON.stringify(bundle, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `plan-${safe}-${format(new Date(), 'yyyy-MM-dd')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
