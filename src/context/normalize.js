import { format } from 'date-fns';
import { defaultPriorities } from '../utils/colors';

// Two-pass repair for anything that comes out of localStorage or a backup file.
//
// Pass one fixes IDENTITY: the object-map key is canonical, and a record whose
// internal `id` disagrees gets rewritten — recording an alias so references to
// the old id can still be found.
// Pass two fixes REFERENCES: every foreign key is resolved through those alias
// maps, and anything still unresolvable is handled by the orphan policy below.
//
// Policy is repair-over-reject: rejecting a backup drops the user to seed data
// and costs them everything, so we keep what can be kept. Tasks that can't be
// placed are moved into a "Recovered items" plan rather than dropped or left
// invisibly stranded. See docs/data-schema.md.

export const RECOVERY_PLAN_ID = '__recovered_plan__';
export const RECOVERY_BUCKET_ID = '__recovered_bucket__';
export const RECOVERY_PLAN_NAME = 'Recovered items';
export const RECOVERY_BUCKET_NAME = 'Recovered tasks';

const RECURRENCES = [null, 'daily', 'weekly', 'monthly'];
const COMPLETION_STATUSES = ['all', 'completed', 'incomplete'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, fallback) => (typeof v === 'string' ? v : fallback);
const arr = (v) => (Array.isArray(v) ? v : []);
const strArr = (v) => arr(v).filter(x => typeof x === 'string');
const uniq = (a) => [...new Set(a)];
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

// 'yyyy-MM-dd' AND a real calendar day — '2026-02-31' matches the pattern but
// isn't a date, and parseISO would roll it forward silently.
function isoDate(v) {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return null;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const real = dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  return real ? v : null;
}

// Local wall time 'yyyy-MM-ddTHH:mm', the shape meetings store.
function localDateTime(v) {
  if (typeof v !== 'string' || !DATETIME_RE.test(v)) return null;
  const [date, time] = v.split('T');
  if (!isoDate(date)) return null;
  const [hh, mm] = time.split(':').map(Number);
  return hh <= 23 && mm <= 59 ? v : null;
}

// Timestamps are free-form ISO; anything unparseable becomes `fallback`.
function timestamp(v, fallback) {
  if (typeof v !== 'string') return fallback;
  return Number.isNaN(Date.parse(v)) ? fallback : v;
}

// ── Pass one: canonical identities ──────────────────────────────────────────
// Returns the records keyed canonically, plus oldId → key aliases.
//
// Ambiguity (two records claiming the same old id) is resolved deterministically
// rather than by object insertion order: keys are sorted and the first claimant
// wins. Later claimants are reported in `ambiguous` and simply don't get an
// alias, so their stale references resolve to nothing and hit the orphan policy
// instead of being silently attached to the wrong entity.
function identities(slice) {
  const records = {};
  const alias = new Map();
  const ambiguous = new Set();
  if (!isPlainObject(slice)) return { records, alias, ambiguous };

  const keys = Object.keys(slice).sort();
  for (const key of keys) {
    if (isPlainObject(slice[key])) records[key] = { ...slice[key], id: key };
  }
  for (const key of keys) {
    const oldId = slice[key]?.id;
    if (typeof oldId !== 'string' || oldId === key) continue;
    // Never alias away an id that a real record already owns.
    if (Object.prototype.hasOwnProperty.call(records, oldId)) continue;
    if (alias.has(oldId)) { ambiguous.add(oldId); continue; }
    alias.set(oldId, key);
  }
  return { records, alias, ambiguous };
}

// ── Pass two: reference resolution ──────────────────────────────────────────
const resolverFor = ({ records, alias }) => (id) => {
  if (typeof id !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(records, id)) return id;
  return alias.get(id) ?? null;
};

function normalizeChecklist(v) {
  return arr(v)
    .filter(isPlainObject)
    .map((c, i) => ({
      ...c,
      id: str(c.id, `check-${i}`),
      text: str(c.text, ''),
      completed: !!c.completed,
    }));
}

function normalizeNotes(v, now) {
  return arr(v)
    .filter(isPlainObject)
    .map((n, i) => ({
      ...n,
      id: str(n.id, `note-${i}`),
      text: str(n.text, ''),
      authorName: str(n.authorName, 'Unknown'),
      createdAt: timestamp(n.createdAt, now),
      updatedAt: timestamp(n.updatedAt, now),
    }));
}

// null unless it's a shape the reducer can actually advance.
function normalizeRecurrenceEnd(v) {
  if (!isPlainObject(v)) return null;
  if (v.type === 'after') {
    const remaining = num(v.remaining, null);
    return remaining !== null && remaining >= 1 ? { type: 'after', remaining: Math.floor(remaining) } : null;
  }
  if (v.type === 'on') {
    const date = isoDate(v.date);
    return date ? { type: 'on', date } : null;
  }
  return null;
}

function normalizeMeeting(v, resolveMember, now, todayLocal) {
  if (!isPlainObject(v)) return null;
  // An unusable start is repaired, not grounds for dropping the meeting: the
  // subject and attendee list are the parts the user actually typed, and the
  // date is the one field they can trivially re-pick. Defaults to 09:00 today,
  // consistent with how a newly scheduled meeting starts out.
  const start = localDateTime(v.start) ?? `${todayLocal}T09:00`;
  return {
    ...v,
    id: str(v.id, 'meeting'),
    provider: str(v.provider, 'teams'),
    subject: str(v.subject, ''),
    start,
    durationMinutes: Math.max(1, Math.floor(num(v.durationMinutes, 30))),
    joinUrl: str(v.joinUrl, null),
    attendeeIds: uniq(strArr(v.attendeeIds).map(resolveMember).filter(Boolean)),
    createdAt: timestamp(v.createdAt, now),
    updatedAt: timestamp(v.updatedAt, now),
  };
}

export function normalizeState(state) {
  const now = new Date().toISOString();
  // Local, not the UTC date inside `now` — every date the app stores is local
  // wall time, and mixing the two shifts dates for anyone west of UTC.
  const todayLocal = format(new Date(), 'yyyy-MM-dd');
  const src = isPlainObject(state) ? state : {};

  // ── Pass one ──────────────────────────────────────────────────────────────
  const planIds = identities(src.plans);
  const bucketIds = identities(src.buckets);
  const taskIds = identities(src.tasks);
  const memberIds = identities(src.members);
  const labelIds = identities(src.labels);
  const priorityIds = identities(src.priorities);

  const resolvePlan = resolverFor(planIds);
  const resolveBucket = resolverFor(bucketIds);
  const resolveMember = resolverFor(memberIds);
  const resolveLabel = resolverFor(labelIds);
  const resolvePriority = resolverFor(priorityIds);

  const plans = {};
  for (const [id, p] of Object.entries(planIds.records)) {
    plans[id] = {
      ...p,
      name: str(p.name, 'Untitled plan'),
      color: str(p.color, '#3b82f6'),
      createdAt: timestamp(p.createdAt, now),
      archived: !!p.archived,
    };
  }

  const members = {};
  for (const [id, m] of Object.entries(memberIds.records)) {
    members[id] = { ...m, name: str(m.name, 'Unknown member'), color: str(m.color, '#9ca3af') };
  }

  const labels = {};
  for (const [id, l] of Object.entries(labelIds.records)) {
    labels[id] = { ...l, name: str(l.name, 'Label'), color: str(l.color, '#9ca3af') };
  }

  let priorities = {};
  for (const [id, p] of Object.entries(priorityIds.records)) {
    priorities[id] = {
      ...p,
      name: str(p.name, 'Priority'),
      color: str(p.color, '#9ca3af'),
      order: num(p.order, 0),
    };
  }
  // Every task carries a priority id and the pickers read this slice, so an
  // unusable one would leave the UI with no priorities at all.
  if (Object.keys(priorities).length === 0) priorities = defaultPriorities();
  const fallbackPriorityId = Object.values(priorities).sort((a, b) => a.order - b.order)[0].id;

  // Recovery records are created only if something actually needs them, so a
  // healthy workspace never grows a stray plan. Because the ids are fixed, a
  // second pass finds them already present and adds nothing — that's what keeps
  // normalization idempotent.
  let needsRecoveryPlan = false;
  let needsRecoveryBucket = false;

  const buckets = {};
  for (const [id, b] of Object.entries(bucketIds.records)) {
    let planId = resolvePlan(b.planId);
    if (!planId) { planId = RECOVERY_PLAN_ID; needsRecoveryPlan = true; }
    buckets[id] = {
      ...b,
      planId,
      name: str(b.name, 'Untitled bucket'),
      color: str(b.color, '#94a3b8'),
      order: num(b.order, 0),
    };
  }

  const tasks = {};
  let taskIndex = 0;
  for (const [id, t] of Object.entries(taskIds.records)) {
    // A task lives in a bucket; the bucket decides the plan. Trusting the
    // bucket keeps the two consistent, so a task can't render on one plan's
    // board while counting toward another plan's stats.
    let bucketId = resolveBucket(t.bucketId);
    let planId;
    if (bucketId) {
      planId = buckets[bucketId].planId;
    } else {
      bucketId = RECOVERY_BUCKET_ID;
      planId = RECOVERY_PLAN_ID;
      needsRecoveryBucket = true;
      needsRecoveryPlan = true;
    }

    // Legacy single assignee (v3 and earlier, or a hand-edited file) folds into
    // the list rather than lingering as a second source of truth.
    const legacy = typeof t.assigneeId === 'string' ? [t.assigneeId] : [];
    const { assigneeId: _legacy, ...rest } = t;

    tasks[id] = {
      ...rest,
      id,
      planId,
      bucketId,
      title: str(t.title, 'Untitled task'),
      description: str(t.description, ''),
      priority: resolvePriority(t.priority) ?? fallbackPriorityId,
      startDate: isoDate(t.startDate),
      dueDate: isoDate(t.dueDate),
      assigneeIds: uniq([...strArr(t.assigneeIds), ...legacy].map(resolveMember).filter(Boolean)),
      labelIds: uniq(strArr(t.labelIds).map(resolveLabel).filter(Boolean)),
      checklist: normalizeChecklist(t.checklist),
      notesList: normalizeNotes(t.notesList, now),
      recurrence: RECURRENCES.includes(t.recurrence) ? t.recurrence ?? null : null,
      recurrenceEnd: normalizeRecurrenceEnd(t.recurrenceEnd),
      meeting: normalizeMeeting(t.meeting, resolveMember, now, todayLocal),
      completed: !!t.completed,
      archived: !!t.archived,
      order: num(t.order, taskIndex),
      createdAt: timestamp(t.createdAt, now),
      updatedAt: timestamp(t.updatedAt, now),
    };
    taskIndex += 1;
  }

  if (needsRecoveryPlan && !plans[RECOVERY_PLAN_ID]) {
    plans[RECOVERY_PLAN_ID] = {
      id: RECOVERY_PLAN_ID,
      name: RECOVERY_PLAN_NAME,
      description: 'Items whose plan or bucket could not be resolved when this workspace was loaded.',
      color: '#64748b',
      archived: false,
      createdAt: now,
    };
  }
  if (needsRecoveryBucket && !buckets[RECOVERY_BUCKET_ID]) {
    buckets[RECOVERY_BUCKET_ID] = {
      id: RECOVERY_BUCKET_ID,
      planId: RECOVERY_PLAN_ID,
      name: RECOVERY_BUCKET_NAME,
      color: '#94a3b8',
      order: 0,
    };
  }

  const f = isPlainObject(src.filters) ? src.filters : {};

  // `null` is meaningful in this list — it IS the Unassigned filter. So a
  // member id that fails to resolve has to be dropped outright, never mapped to
  // null: that would silently turn "tasks assigned to Alex" into "tasks
  // assigned to nobody" and quietly show the wrong board.
  const filterAssignees = [];
  for (const entry of arr(f.assigneeIds)) {
    if (entry === null) { filterAssignees.push(null); continue; }
    if (typeof entry !== 'string') continue;
    const resolved = resolveMember(entry);
    if (resolved) filterAssignees.push(resolved);
  }

  const filters = {
    ...f,
    search: str(f.search, ''),
    priorities: uniq(strArr(f.priorities).map(resolvePriority).filter(Boolean)),
    assigneeIds: uniq(filterAssignees),
    labelIds: uniq(strArr(f.labelIds).map(resolveLabel).filter(Boolean)),
    dueDateStart: isoDate(f.dueDateStart),
    dueDateEnd: isoDate(f.dueDateEnd),
    completionStatus: COMPLETION_STATUSES.includes(f.completionStatus) ? f.completionStatus : 'all',
  };

  // A junk currentPlanId would render an empty app while plans exist, so fall
  // back to the earliest plan (ties broken by id) instead of nothing.
  let currentPlanId = resolvePlan(src.currentPlanId);
  if (!currentPlanId) {
    const first = Object.values(plans)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
    currentPlanId = first ? first.id : null;
  }

  return {
    ...src,
    plans,
    buckets,
    tasks,
    members,
    labels,
    priorities,
    filters,
    currentView: str(src.currentView, 'board'),
    currentPlanId,
    darkMode: !!src.darkMode,
    sidebarCollapsed: !!src.sidebarCollapsed,
  };
}
