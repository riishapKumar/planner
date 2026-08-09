import { format } from 'date-fns';
import { SCHEMA_VERSION } from '../context/PlannerContext';

// Per-plan transfer format. Distinct from the whole-workspace backup wrapper.
// Shape: { type: 'planner-plan', version, plan, buckets[], tasks[], members[], labels[] }
// members[]/labels[] contain ONLY the records referenced by the plan's tasks.

export function buildPlanBundle(state, planId) {
  const plan = state.plans[planId];
  const buckets = Object.values(state.buckets).filter(b => b.planId === planId);
  // Include archived tasks — archive is reversible, so they must travel with the
  // plan (the imported copy preserves archived state) rather than being dropped.
  const tasks = Object.values(state.tasks).filter(t => t.planId === planId);
  const memberIds = new Set(tasks.flatMap(t => t.assigneeIds || []).filter(Boolean));
  const labelIds = new Set(tasks.flatMap(t => t.labelIds || []));
  const members = Object.values(state.members).filter(m => memberIds.has(m.id));
  const labels = Object.values(state.labels).filter(l => labelIds.has(l.id));
  return { type: 'planner-plan', version: SCHEMA_VERSION, plan, buckets, tasks, members, labels };
}

// Structural + type/version validation. Returns true only for a fully valid bundle.
export function validatePlanBundle(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (obj.type !== 'planner-plan') return false;
  // Plan bundles are shape-stable across schema versions so far — accept any
  // version we understand rather than rejecting older exports.
  if (typeof obj.version !== 'number' || obj.version < 1 || obj.version > SCHEMA_VERSION) return false;
  if (!obj.plan || typeof obj.plan !== 'object') return false;
  if (!Array.isArray(obj.buckets)) return false;
  if (!Array.isArray(obj.tasks)) return false;
  if (!Array.isArray(obj.members)) return false;
  if (!Array.isArray(obj.labels)) return false;
  // Record-level checks: a valid container can still hold records that crash
  // the app later (Sidebar sorts plans by createdAt, search lowercases task
  // titles) — require the identity fields downstream code dereferences.
  const hasId = (r) => !!r && typeof r === 'object' && typeof r.id === 'string' && r.id.length > 0;
  if (!hasId(obj.plan) || typeof obj.plan.name !== 'string' || !obj.plan.name) return false;
  if (!obj.buckets.every(b => hasId(b) && typeof b.name === 'string')) return false;
  if (!obj.tasks.every(t => hasId(t) && typeof t.title === 'string')) return false;
  if (!obj.members.every(hasId)) return false;
  if (!obj.labels.every(hasId)) return false;
  return true;
}

// Pure transform: regenerate every id and rewire all internal references so the
// imported plan is a fresh, independent copy. `generateId` is injected for testability.
export function transformPlanBundle(bundle, generateId) {
  const newPlanId = generateId();
  const now = new Date().toISOString();

  const bucketIdMap = {};
  bundle.buckets.forEach(b => { bucketIdMap[b.id] = generateId(); });
  const memberIdMap = {};
  bundle.members.forEach(m => { memberIdMap[m.id] = generateId(); });
  const labelIdMap = {};
  bundle.labels.forEach(l => { labelIdMap[l.id] = generateId(); });

  // Normalize fields downstream code depends on (Sidebar sorts by createdAt,
  // My Tasks sorts by updatedAt) so a hand-edited bundle can't crash the app.
  const plan = { ...bundle.plan, id: newPlanId, createdAt: bundle.plan.createdAt || now };

  const buckets = bundle.buckets.map((b, i) => ({
    ...b,
    id: bucketIdMap[b.id],
    planId: newPlanId,
    order: typeof b.order === 'number' ? b.order : i,
    color: b.color || '#6366f1',
  }));

  // A task whose bucketId doesn't resolve would render in no board column while
  // still counting in stats — route strays to a real bucket instead.
  let fallbackBucketId = buckets[0]?.id ?? null;
  if (!fallbackBucketId && bundle.tasks.some(t => !bucketIdMap[t.bucketId])) {
    fallbackBucketId = generateId();
    buckets.push({ id: fallbackBucketId, planId: newPlanId, name: 'Imported', color: '#6366f1', order: 0 });
  }

  // `legacyAssignee` is pulled out of the spread so a v3 bundle's single
  // assigneeId is upgraded rather than riding along beside the new list.
  const tasks = bundle.tasks.map(({ assigneeId: legacyAssignee, ...t }, i) => ({
    ...t,
    id: generateId(),
    planId: newPlanId,
    bucketId: bucketIdMap[t.bucketId] ?? fallbackBucketId,
    // Accepts v3 bundles (single assigneeId) as well as v4 lists.
    assigneeIds: (t.assigneeIds ?? (legacyAssignee != null ? [legacyAssignee] : []))
      .map(id => memberIdMap[id])
      .filter(Boolean),
    labelIds: (t.labelIds || []).map(id => labelIdMap[id]).filter(Boolean),
    checklist: Array.isArray(t.checklist) ? t.checklist : [],
    completed: !!t.completed,
    order: typeof t.order === 'number' ? t.order : i,
    createdAt: t.createdAt || now,
    updatedAt: t.updatedAt || now,
  }));

  const members = bundle.members.map(m => ({ ...m, id: memberIdMap[m.id] }));
  const labels = bundle.labels.map(l => ({ ...l, id: labelIdMap[l.id] }));

  return { plan, buckets, tasks, members, labels };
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
