import { defaultPriorities } from '../utils/colors';

// Two-pass repair for anything that comes out of localStorage or a backup file.
//
// Pass one fixes IDENTITY: the object-map key is canonical, and a record whose
// internal `id` disagrees gets rewritten — recording an alias so references to
// the old id can still be found, but ONLY when that old id has exactly one
// claimant. Ambiguity is never resolved by guessing.
// Pass two fixes REFERENCES: every foreign key is resolved through those alias
// maps, and anything still unresolvable follows the orphan policy.
//
// Policy is repair-over-reject: rejecting a backup drops the user to seed data
// and costs them everything, so we keep what can be kept. See docs/data-schema.md.

// Preferred ids for generated recovery containers. They are only *preferred* —
// an imported workspace may legitimately own these keys, and a user record is
// never overwritten or repurposed to make room. Generated containers carry
// `recovered: true`, which is how a later pass finds and reuses one instead of
// creating a second.
export const RECOVERY_PLAN_BASE = '__recovered_plan__';
export const RECOVERY_BUCKET_BASE = '__recovered_bucket__';
export const RECOVERY_PLAN_NAME = 'Recovered items';
export const RECOVERY_BUCKET_NAME = 'Recovered tasks';

export const VIEWS = ['board', 'gantt', 'schedule', 'mytasks', 'archived'];
const RECURRENCES = [null, 'daily', 'weekly', 'monthly'];
const COMPLETION_STATUSES = ['all', 'completed', 'incomplete'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const EMAIL_RE = /^\S+@\S+$/;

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

// Canonical ISO output, not merely "something Date.parse tolerated" — so two
// equivalent spellings of the same instant normalize to one string and repeated
// normalization is stable.
function timestamp(v, fallback) {
  if (typeof v !== 'string') return fallback;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? fallback : new Date(ms).toISOString();
}

function email(v) {
  if (typeof v !== 'string') return null;      // a number here crashes picker search
  const trimmed = v.trim();
  return EMAIL_RE.test(trimmed) ? trimmed : null;
}

// Day-of-month anchors for a monthly series; anything outside 1–31 is unusable.
function recurrenceAnchor(v) {
  if (!isPlainObject(v)) return null;
  const day = (d) => {
    const n = num(d, null);
    return n !== null && Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
  };
  const start = day(v.start);
  const due = day(v.due);
  return start === null && due === null ? null : { start, due };
}

// ── Pass one: canonical identities ──────────────────────────────────────────
// Returns records keyed canonically, plus oldId → key aliases.
//
// An old id claimed by more than one record is AMBIGUOUS and gets no alias at
// all. Picking a winner (by sort order or anything else) would silently attach
// a stale reference to an arbitrary entity; leaving it unresolved lets the
// reference fall through to the documented policy for its type instead.
function identities(slice) {
  const records = {};
  const alias = new Map();
  const ambiguous = new Set();
  if (!isPlainObject(slice)) return { records, alias, ambiguous };

  const keys = Object.keys(slice).sort();
  for (const key of keys) {
    if (isPlainObject(slice[key])) records[key] = { ...slice[key], id: key };
  }

  // Count claimants before aliasing anything, so insertion order can't decide.
  const claims = new Map();
  for (const key of keys) {
    const oldId = slice[key]?.id;
    if (typeof oldId !== 'string' || oldId === key) continue;
    // Never alias away an id that a real record already owns.
    if (Object.prototype.hasOwnProperty.call(records, oldId)) continue;
    if (!claims.has(oldId)) claims.set(oldId, []);
    claims.get(oldId).push(key);
  }
  for (const [oldId, claimants] of claims) {
    if (claimants.length === 1) alias.set(oldId, claimants[0]);
    else ambiguous.add(oldId);
  }
  return { records, alias, ambiguous };
}

const resolverFor = ({ records, alias }) => (id) => {
  if (typeof id !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(records, id)) return id;
  return alias.get(id) ?? null;
};

// First free id derived from `base`. Deterministic for a given set of taken ids.
function reserveId(base, taken) {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}__${n}`)) n += 1;
  return `${base}__${n}`;
}

// A previously generated container, identified by its marker rather than by its
// id — the id may have been suffixed to dodge a collision.
const findGenerated = (map) => Object.keys(map).sort().find(k => map[k].recovered === true) ?? null;

// Generated ids stay unique even when an explicit id already used the same
// name, so two checklist rows can't share one id.
function uniqueId(preferred, used) {
  let candidate = preferred;
  let n = 2;
  while (used.has(candidate)) { candidate = `${preferred}-${n}`; n += 1; }
  used.add(candidate);
  return candidate;
}

function normalizeChecklist(v) {
  const used = new Set();
  const items = arr(v).filter(isPlainObject);
  for (const c of items) if (typeof c.id === 'string' && !used.has(c.id)) used.add(c.id);
  return items.map((c, i) => ({
    ...c,
    id: typeof c.id === 'string' && c.id ? c.id : uniqueId(`check-${i}`, used),
    text: str(c.text, ''),
    completed: !!c.completed,
  }));
}

function normalizeNotes(v, now) {
  const used = new Set();
  const items = arr(v).filter(isPlainObject);
  for (const n of items) if (typeof n.id === 'string' && !used.has(n.id)) used.add(n.id);
  return items.map((n, i) => ({
    ...n,
    id: typeof n.id === 'string' && n.id ? n.id : uniqueId(`note-${i}`, used),
    text: str(n.text, ''),
    authorName: str(n.authorName, 'Unknown'),
    createdAt: timestamp(n.createdAt, now),
    updatedAt: timestamp(n.updatedAt, now),
  }));
}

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

// An unusable `start` becomes null rather than an invented appointment: the
// subject and attendees are what the user actually typed, but a date they never
// chose would be a fabricated commitment. The UI treats a startless meeting as
// a draft and asks for a date before it can be sent or exported.
function normalizeMeeting(v, resolveMember, now) {
  if (!isPlainObject(v)) return null;
  return {
    ...v,
    id: str(v.id, 'meeting'),
    provider: str(v.provider, 'teams'),
    subject: str(v.subject, ''),
    start: localDateTime(v.start),
    durationMinutes: Math.max(1, Math.floor(num(v.durationMinutes, 30))),
    joinUrl: str(v.joinUrl, null),
    attendeeIds: uniq(strArr(v.attendeeIds).map(resolveMember).filter(Boolean)),
    createdAt: timestamp(v.createdAt, now),
    updatedAt: timestamp(v.updatedAt, now),
  };
}

/**
 * Repair a persisted state object into the canonical shape.
 *
 * Pure, deterministic and idempotent GIVEN the same `now`:
 * normalizeState(normalizeState(s, o), o) deep-equals normalizeState(s, o).
 * Never mutates its input.
 *
 * @param state raw persisted state (anything at all — null, a string, an array)
 * @param options.now ISO reference instant used for every generated timestamp.
 *   The load/import boundary supplies one so a repair is reproducible. The
 *   documented fallback is the current clock, which makes the call
 *   non-deterministic — supply `now` when the result must be comparable.
 */
export function normalizeState(state, { now: nowOption } = {}) {
  const now = timestamp(nowOption, new Date().toISOString());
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
    members[id] = { ...m, name: str(m.name, 'Unknown member'), email: email(m.email), color: str(m.color, '#9ca3af') };
  }

  const labels = {};
  for (const [id, l] of Object.entries(labelIds.records)) {
    labels[id] = { ...l, name: str(l.name, 'Label'), color: str(l.color, '#9ca3af') };
  }

  let priorities = {};
  for (const [id, p] of Object.entries(priorityIds.records)) {
    priorities[id] = { ...p, name: str(p.name, 'Priority'), color: str(p.color, '#9ca3af'), order: num(p.order, 0) };
  }
  if (Object.keys(priorities).length === 0) priorities = defaultPriorities();
  const fallbackPriorityId = Object.values(priorities).sort((a, b) => a.order - b.order)[0].id;

  // Recovery containers are resolved lazily: nothing is created for a healthy
  // workspace. An existing generated container is reused (found by marker, not
  // by id), and otherwise an id is derived that cannot collide with a record
  // the user owns.
  let recoveryPlanId = null;
  let createdRecoveryPlan = false;
  const getRecoveryPlanId = () => {
    if (recoveryPlanId) return recoveryPlanId;
    const existing = findGenerated(plans);
    if (existing) { recoveryPlanId = existing; return recoveryPlanId; }
    recoveryPlanId = reserveId(RECOVERY_PLAN_BASE, new Set(Object.keys(plans)));
    createdRecoveryPlan = true;
    return recoveryPlanId;
  };

  const buckets = {};
  for (const [id, b] of Object.entries(bucketIds.records)) {
    const resolved = resolvePlan(b.planId);
    buckets[id] = {
      ...b,
      planId: resolved ?? getRecoveryPlanId(),
      name: str(b.name, 'Untitled bucket'),
      color: str(b.color, '#94a3b8'),
      order: num(b.order, 0),
    };
  }

  let recoveryBucketId = null;
  let createdRecoveryBucket = false;
  const getRecoveryBucketId = () => {
    if (recoveryBucketId) return recoveryBucketId;
    const existing = findGenerated(buckets);
    if (existing) { recoveryBucketId = existing; return recoveryBucketId; }
    recoveryBucketId = reserveId(RECOVERY_BUCKET_BASE, new Set(Object.keys(buckets)));
    createdRecoveryBucket = true;
    return recoveryBucketId;
  };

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
      bucketId = getRecoveryBucketId();
      planId = getRecoveryPlanId();
    }

    // Legacy single assignee (v3 and earlier, or a hand-edited file) folds into
    // the list rather than lingering as a second source of truth.
    const legacyAssignee = typeof t.assigneeId === 'string' ? [t.assigneeId] : [];
    // Legacy free-text `notes` (pre-notesList) becomes a real note so the text
    // the user wrote stays visible instead of being stranded on a dead field.
    const legacyNotes = typeof t.notes === 'string' && t.notes.trim()
      ? [{ id: 'note-legacy', text: t.notes.trim(), authorName: 'Unknown', createdAt: now, updatedAt: now }]
      : [];
    const { assigneeId: _a, notes: _n, ...rest } = t;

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
      assigneeIds: uniq([...strArr(t.assigneeIds), ...legacyAssignee].map(resolveMember).filter(Boolean)),
      labelIds: uniq(strArr(t.labelIds).map(resolveLabel).filter(Boolean)),
      checklist: normalizeChecklist(t.checklist),
      notesList: [...legacyNotes, ...normalizeNotes(t.notesList, now)],
      recurrence: RECURRENCES.includes(t.recurrence) ? t.recurrence ?? null : null,
      recurrenceEnd: normalizeRecurrenceEnd(t.recurrenceEnd),
      recurrenceAnchor: recurrenceAnchor(t.recurrenceAnchor),
      meeting: normalizeMeeting(t.meeting, resolveMember, now),
      completed: !!t.completed,
      archived: !!t.archived,
      order: num(t.order, taskIndex),
      createdAt: timestamp(t.createdAt, now),
      updatedAt: timestamp(t.updatedAt, now),
    };
    taskIndex += 1;
  }

  if (createdRecoveryPlan) {
    plans[recoveryPlanId] = {
      id: recoveryPlanId,
      name: RECOVERY_PLAN_NAME,
      description: 'Items whose plan or bucket could not be resolved when this workspace was loaded.',
      color: '#64748b',
      archived: false,
      recovered: true,
      createdAt: now,
    };
  }
  if (createdRecoveryBucket) {
    buckets[recoveryBucketId] = {
      id: recoveryBucketId,
      planId: getRecoveryPlanId(),
      name: RECOVERY_BUCKET_NAME,
      color: '#94a3b8',
      order: 0,
      recovered: true,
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

  // An unusable currentPlanId would render an empty app while plans exist. An
  // ambiguous id resolves to nothing and is NOT guessed at — it just falls
  // through to this fallback, which prefers a plan the sidebar actually shows.
  let currentPlanId = resolvePlan(src.currentPlanId);
  if (!currentPlanId) {
    const byAge = (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    const active = Object.values(plans).filter(p => !p.archived).sort(byAge);
    const any = Object.values(plans).sort(byAge);
    currentPlanId = (active[0] ?? any[0])?.id ?? null;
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
    currentView: VIEWS.includes(src.currentView) ? src.currentView : 'board',
    currentPlanId,
    darkMode: !!src.darkMode,
    sidebarCollapsed: !!src.sidebarCollapsed,
  };
}
