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

// Used when a caller supplies no usable `now`. A FIXED sentinel rather than the
// current clock, because reading the clock here would make identical input
// produce different output run to run — the exact property the tests rely on.
// Production never sees it: both the localStorage load and the file-import path
// pass a real reference instant. A 1970 timestamp on a repaired record is also
// conspicuous, which is the right signal that a boundary forgot to supply one.
export const FALLBACK_NOW = '1970-01-01T00:00:00.000Z';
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
// JSON map keys are data, including the legacy __proto__ setter name. Define
// own records without invoking that setter or changing the map's prototype.
const putRecord = (map, id, value) => Object.defineProperty(map, id, { value, enumerable: true, writable: true, configurable: true });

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
    if (isPlainObject(slice[key])) putRecord(records, key, { ...slice[key], id: key });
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

// Assign ids across a WHOLE list in one pass, so duplicates among explicit ids
// are repaired too — not just missing ones. Position-based, therefore
// deterministic, and stable on a second pass because the ids it produces are
// already unique.
function withUniqueIds(items, prefix) {
  const used = new Set();
  return items.map((item, i) => {
    let id = typeof item.id === 'string' && item.id ? item.id : `${prefix}-${i}`;
    if (used.has(id)) {
      let n = 2;
      while (used.has(`${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    used.add(id);
    return { ...item, id };
  });
}

function normalizeChecklist(v) {
  const items = arr(v).filter(isPlainObject).map(c => ({ ...c, text: str(c.text, ''), completed: !!c.completed }));
  return withUniqueIds(items, 'check');
}

// Takes the already-combined list (legacy free-text note first, if any) so the
// legacy entry participates in uniqueness instead of being prepended afterwards
// and colliding with an existing `note-legacy`.
function normalizeNotes(items, now) {
  const shaped = items.filter(isPlainObject).map(n => ({
    ...n,
    text: str(n.text, ''),
    authorName: str(n.authorName, 'Unknown'),
    createdAt: timestamp(n.createdAt, now),
    updatedAt: timestamp(n.updatedAt, now),
  }));
  return withUniqueIds(shaped, 'note');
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
 *   The load/import boundary supplies one so a repair is reproducible. When it
 *   is missing or unusable, the fixed `FALLBACK_NOW` sentinel is used — never
 *   the current clock, so the function is deterministic for every caller.
 */
export function normalizeState(state, { now: nowOption } = {}) {
  const now = timestamp(nowOption, FALLBACK_NOW);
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
    putRecord(plans, id, {
      ...p,
      name: str(p.name, 'Untitled plan'),
      color: str(p.color, '#3b82f6'),
      createdAt: timestamp(p.createdAt, now),
      archived: !!p.archived,
    });
  }

  const members = {};
  for (const [id, m] of Object.entries(memberIds.records)) {
    putRecord(members, id, { ...m, name: str(m.name, 'Unknown member'), email: email(m.email), color: str(m.color, '#9ca3af') });
  }

  const labels = {};
  for (const [id, l] of Object.entries(labelIds.records)) {
    putRecord(labels, id, { ...l, name: str(l.name, 'Label'), color: str(l.color, '#9ca3af') });
  }

  let priorities = {};
  for (const [id, p] of Object.entries(priorityIds.records)) {
    putRecord(priorities, id, { ...p, name: str(p.name, 'Priority'), color: str(p.color, '#9ca3af'), order: num(p.order, 0) });
  }
  if (Object.keys(priorities).length === 0) priorities = defaultPriorities();
  const fallbackPriorityId = Object.values(priorities).sort((a, b) => a.order - b.order)[0].id;

  // Recovery containers are resolved lazily — nothing is created for a healthy
  // workspace — but the plan and the bucket are chosen as ONE operation: the
  // bucket is always inside the selected plan, and an orphan task derives its
  // plan from the bucket it actually lands in. Choosing them independently let
  // a damaged v5 file produce a task whose plan disagreed with its bucket, which
  // a second pass then silently changed.
  //
  // Consolidation policy (deterministic, data-preserving): at most one plan and
  // one bucket keep the `recovered` marker. Extra marked records are DEMOTED to
  // ordinary records — they keep their name, their tasks and their place. None
  // are deleted or renamed.
  let recoveryPlanId = null;
  const getRecoveryPlanId = () => {
    if (recoveryPlanId) return recoveryPlanId;
    // Prefer an active marked plan: a newly recovered task has to be reachable,
    // and a plan the user archived should stay archived.
    const marked = Object.keys(plans).filter(k => plans[k].recovered === true).sort();
    const active = marked.find(k => !plans[k].archived);
    if (active) { recoveryPlanId = active; return recoveryPlanId; }

    recoveryPlanId = reserveId(RECOVERY_PLAN_BASE, new Set(Object.keys(plans)));
    plans[recoveryPlanId] = {
      id: recoveryPlanId,
      name: RECOVERY_PLAN_NAME,
      description: 'Items whose plan or bucket could not be resolved when this workspace was loaded.',
      color: '#64748b',
      archived: false,
      recovered: true,
      createdAt: now,
    };
    return recoveryPlanId;
  };

  const buckets = {};
  for (const [id, b] of Object.entries(bucketIds.records)) {
    const resolved = resolvePlan(b.planId);
    putRecord(buckets, id, {
      ...b,
      planId: resolved ?? getRecoveryPlanId(),
      name: str(b.name, 'Untitled bucket'),
      color: str(b.color, '#94a3b8'),
      order: num(b.order, 0),
    });
  }

  let recoveryBucketId = null;
  const getRecoveryBucketId = () => {
    if (recoveryBucketId) return recoveryBucketId;
    const planId = getRecoveryPlanId();
    // Only a marked bucket that already lives in the selected recovery plan can
    // serve as the container. One pointing at an ordinary or missing plan is
    // not adopted — it is left where it is and demoted below.
    const existing = Object.keys(buckets).sort()
      .find(k => buckets[k].recovered === true && buckets[k].planId === planId);
    if (existing) { recoveryBucketId = existing; return recoveryBucketId; }

    recoveryBucketId = reserveId(RECOVERY_BUCKET_BASE, new Set(Object.keys(buckets)));
    buckets[recoveryBucketId] = {
      id: recoveryBucketId,
      planId,
      name: RECOVERY_BUCKET_NAME,
      color: '#94a3b8',
      order: 0,
      recovered: true,
    };
    return recoveryBucketId;
  };

  const tasks = {};
  let taskIndex = 0;
  for (const [id, t] of Object.entries(taskIds.records)) {
    // A task lives in a bucket; the bucket decides the plan. Trusting the
    // bucket keeps the two consistent, so a task can't render on one plan's
    // board while counting toward another plan's stats.
    // The plan ALWAYS comes from the bucket the task actually lands in —
    // including the recovery bucket, whose planId is guaranteed to be the
    // selected recovery plan. Never assign the two independently.
    const bucketId = resolveBucket(t.bucketId) ?? getRecoveryBucketId();
    const planId = buckets[bucketId].planId;

    // Legacy single assignee (v3 and earlier, or a hand-edited file) folds into
    // the list rather than lingering as a second source of truth.
    const legacyAssignee = typeof t.assigneeId === 'string' ? [t.assigneeId] : [];
    // Legacy free-text `notes` (pre-notesList) becomes a real note so the text
    // the user wrote stays visible instead of being stranded on a dead field.
    const legacyNotes = typeof t.notes === 'string' && t.notes.trim()
      ? [{ id: 'note-legacy', text: t.notes.trim(), authorName: 'Unknown', createdAt: now, updatedAt: now }]
      : [];
    // Combined BEFORE id assignment so the legacy entry competes for uniqueness
    // like any other note — prepending it afterwards let it collide with an
    // existing `note-legacy`.
    const allNotes = [...legacyNotes, ...arr(t.notesList)];
    const { assigneeId: _a, notes: _n, ...rest } = t;

    putRecord(tasks, id, {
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
      notesList: normalizeNotes(allNotes, now),
      recurrence: RECURRENCES.includes(t.recurrence) ? t.recurrence ?? null : null,
      recurrenceEnd: normalizeRecurrenceEnd(t.recurrenceEnd),
      recurrenceAnchor: recurrenceAnchor(t.recurrenceAnchor),
      recurrenceProcessed: typeof t.recurrenceProcessed === 'boolean'
        ? t.recurrenceProcessed : !!t.completed && ['daily', 'weekly', 'monthly'].includes(t.recurrence),
      meeting: normalizeMeeting(t.meeting, resolveMember, now),
      completed: !!t.completed,
      archived: !!t.archived,
      order: num(t.order, taskIndex),
      createdAt: timestamp(t.createdAt, now),
      updatedAt: timestamp(t.updatedAt, now),
    });
    taskIndex += 1;
  }

  // ── Consolidation ─────────────────────────────────────────────────────────
  // Exactly one plan and one bucket may carry the marker. Every other marked
  // record is demoted to an ordinary record — nothing is deleted, renamed or
  // moved, so a plan the user had been treating as their own simply stops
  // claiming to be a system container.
  const keptPlan = recoveryPlanId
    ?? Object.keys(plans).filter(k => plans[k].recovered === true).sort()
      .find(k => !plans[k].archived)
    ?? Object.keys(plans).filter(k => plans[k].recovered === true).sort()[0]
    ?? null;

  const keptBucket = recoveryBucketId
    ?? (keptPlan
      ? Object.keys(buckets).sort().find(k => buckets[k].recovered === true && buckets[k].planId === keptPlan)
      : null)
    ?? null;

  const demote = (map, keep) => {
    for (const key of Object.keys(map)) {
      if (map[key].recovered === true && key !== keep) {
        const { recovered: _dropped, ...rest } = map[key];
        map[key] = rest;
      }
    }
  };
  demote(plans, keptPlan);
  demote(buckets, keptBucket);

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

  // An unusable currentPlanId would render an empty app while plans exist, and
  // an ARCHIVED one is just as unusable — the sidebar doesn't list it, so the
  // app opens on a plan the user can't navigate back to. An ambiguous id
  // resolves to nothing and is NOT guessed at; it falls through to the same
  // fallback.
  const byAge = (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  const resolvedPlan = resolvePlan(src.currentPlanId);
  let currentPlanId = resolvedPlan && !plans[resolvedPlan].archived ? resolvedPlan : null;
  if (!currentPlanId) {
    const active = Object.values(plans).filter(p => !p.archived).sort(byAge);
    // Only fall back to an archived plan when there is genuinely nothing active,
    // and prefer the one already selected over an arbitrary other.
    const archived = resolvedPlan ? [plans[resolvedPlan]] : Object.values(plans).sort(byAge);
    currentPlanId = (active[0] ?? archived[0])?.id ?? null;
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
