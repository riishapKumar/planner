import { describe, it, expect } from 'vitest';
import {
  normalizeState,
  RECOVERY_PLAN_ID,
  RECOVERY_BUCKET_ID,
} from './normalize';
import { normalizeState as reExported, migrate, validateState, SCHEMA_VERSION } from './PlannerContext';

// Every corruption class Phase 0A calls out. The rule under test throughout is
// repair-over-reject: a damaged backup must come back as a usable workspace,
// never as a throw and never as silent data loss.

const bare = () => ({
  plans: {}, buckets: {}, tasks: {}, members: {}, labels: {}, priorities: {},
  filters: {}, currentView: 'board', currentPlanId: null,
});

const withPlan = () => ({
  ...bare(),
  plans: { p1: { id: 'p1', name: 'Plan', createdAt: '2026-01-01T00:00:00.000Z' } },
  buckets: { b1: { id: 'b1', planId: 'p1', name: 'Backlog', order: 0 } },
});

const deepFreeze = (o) => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
};

describe('normalizeState — module wiring', () => {
  it('is re-exported from PlannerContext so existing importers keep working', () => {
    expect(reExported).toBe(normalizeState);
  });

  it('produces state that passes validateState', () => {
    expect(validateState(normalizeState(undefined))).toBe(true);
    expect(validateState(normalizeState({ tasks: 'nonsense' }))).toBe(true);
  });
});

describe('normalizeState — non-object and primitive input', () => {
  it.each([null, undefined, 0, 'string', true, [], NaN])('survives %p as the whole state', (input) => {
    const out = normalizeState(input);
    expect(validateState(out)).toBe(true);
    expect(out.tasks).toEqual({});
  });

  it.each(['plans', 'buckets', 'tasks', 'members', 'labels', 'priorities'])(
    'survives a null/primitive/array %s slice', (slice) => {
      for (const bad of [null, undefined, 7, 'x', [], true]) {
        const out = normalizeState({ ...bare(), [slice]: bad });
        expect(typeof out[slice]).toBe('object');
        expect(Array.isArray(out[slice])).toBe(false);
      }
    });

  it.each(['plans', 'buckets', 'tasks', 'members', 'labels'])(
    'drops null/primitive/array records inside %s', (slice) => {
      const out = normalizeState({
        ...bare(),
        [slice]: { good: { id: 'good', name: 'ok', title: 'ok' }, bad1: null, bad2: 7, bad3: 'x', bad4: [1, 2] },
      });
      expect(Object.keys(out[slice])).toEqual(['good']);
    });

  it('treats an array where an object map is expected as empty', () => {
    const out = normalizeState({ ...bare(), tasks: [{ id: 't1', title: 'Array task' }] });
    expect(out.tasks).toEqual({});
  });
});

describe('normalizeState — pass one: canonical identity', () => {
  it('recovers a missing id from the map key', () => {
    expect(normalizeState({ ...bare(), members: { m1: { name: 'Alex' } } }).members.m1.id).toBe('m1');
  });

  it('rewrites an id that disagrees with its key', () => {
    expect(normalizeState({ ...bare(), members: { m1: { id: 'legacy', name: 'Alex' } } }).members.m1.id).toBe('m1');
  });

  it('never aliases away an id a real record already owns', () => {
    // b claims a's key; a is real, so a's identity must win and b keeps its own.
    const out = normalizeState({
      ...withPlan(),
      members: { a: { id: 'a', name: 'A' }, b: { id: 'a', name: 'B' } },
      tasks: { t1: { id: 't1', bucketId: 'b1', title: 'T', assigneeIds: ['a'] } },
    });
    expect(out.members.a.name).toBe('A');
    expect(out.members.b.id).toBe('b');
    expect(out.tasks.t1.assigneeIds).toEqual(['a']);
  });
});

describe('normalizeState — pass two: foreign references', () => {
  it('rewrites task references that point at an old internal id', () => {
    const out = normalizeState({
      ...bare(),
      plans: { p1: { id: 'legacy-plan', name: 'Plan', createdAt: '2026-01-01T00:00:00.000Z' } },
      buckets: { b1: { id: 'legacy-bucket', planId: 'legacy-plan', name: 'Backlog' } },
      members: { m1: { id: 'legacy-member', name: 'Alex' } },
      labels: { l1: { id: 'legacy-label', name: 'FE', color: '#fff' } },
      priorities: { high: { id: 'legacy-priority', name: 'High', order: 0 } },
      tasks: { t1: {
        id: 't1', planId: 'legacy-plan', bucketId: 'legacy-bucket', title: 'T',
        assigneeIds: ['legacy-member'], labelIds: ['legacy-label'], priority: 'legacy-priority',
        meeting: { id: 'mtg', subject: 'Sync', start: '2026-03-01T09:00', attendeeIds: ['legacy-member'] },
      } },
    });
    const t = out.tasks.t1;
    expect(t.planId).toBe('p1');
    expect(t.bucketId).toBe('b1');
    expect(t.assigneeIds).toEqual(['m1']);
    expect(t.labelIds).toEqual(['l1']);
    expect(t.priority).toBe('high');
    expect(t.meeting.attendeeIds).toEqual(['m1']);
    expect(out.buckets.b1.planId).toBe('p1');
  });

  it('rewrites currentPlanId and filter references through the alias map', () => {
    const out = normalizeState({
      ...bare(),
      plans: { p1: { id: 'legacy-plan', name: 'P', createdAt: '2026-01-01T00:00:00.000Z' } },
      members: { m1: { id: 'legacy-member', name: 'Alex' } },
      labels: { l1: { id: 'legacy-label', name: 'L', color: '#fff' } },
      priorities: { high: { id: 'legacy-priority', name: 'High', order: 0 } },
      currentPlanId: 'legacy-plan',
      filters: { assigneeIds: ['legacy-member', null], labelIds: ['legacy-label'], priorities: ['legacy-priority'] },
    });
    expect(out.currentPlanId).toBe('p1');
    // Order preserved; the Unassigned entry survives alongside the remapped id.
    expect(out.filters.assigneeIds).toEqual(['m1', null]);
    expect(out.filters.labelIds).toEqual(['l1']);
    expect(out.filters.priorities).toEqual(['high']);
  });

  it('folds a legacy single assigneeId into the list and removes the field', () => {
    const out = normalizeState({
      ...withPlan(),
      members: { m1: { id: 'm1', name: 'Alex' } },
      tasks: { t1: { id: 't1', bucketId: 'b1', title: 'T', assigneeId: 'm1' } },
    });
    expect(out.tasks.t1.assigneeIds).toEqual(['m1']);
    expect(out.tasks.t1).not.toHaveProperty('assigneeId');
  });

  it('resolves ambiguous duplicate legacy ids deterministically and does not guess', () => {
    // Two members both claim 'dup'. Sorted-key order makes 'a' the winner every
    // run; 'b' gets no alias, so a stale 'dup' reference never silently attaches
    // to the wrong person.
    const build = () => ({
      ...withPlan(),
      members: { b: { id: 'dup', name: 'B' }, a: { id: 'dup', name: 'A' } },
      tasks: { t1: { id: 't1', bucketId: 'b1', title: 'T', assigneeIds: ['dup'] } },
    });
    const first = normalizeState(build());
    const second = normalizeState(build());
    expect(first.tasks.t1.assigneeIds).toEqual(['a']);
    expect(second.tasks.t1.assigneeIds).toEqual(first.tasks.t1.assigneeIds);
  });

  it('drops references to entities that do not exist at all', () => {
    const out = normalizeState({
      ...withPlan(),
      tasks: { t1: { id: 't1', bucketId: 'b1', title: 'T', assigneeIds: ['ghost'], labelIds: ['ghost'] } },
      filters: { assigneeIds: ['ghost'], labelIds: ['ghost'], priorities: ['ghost'] },
    });
    expect(out.tasks.t1.assigneeIds).toEqual([]);
    expect(out.tasks.t1.labelIds).toEqual([]);
    expect(out.filters.assigneeIds).toEqual([]);
    expect(out.filters.labelIds).toEqual([]);
    expect(out.filters.priorities).toEqual([]);
  });

  it('never turns a dangling assignee filter into the Unassigned filter', () => {
    // Mapping an unresolvable id to null would silently change "assigned to
    // Alex" into "assigned to nobody" and show a different board.
    const out = normalizeState({ ...withPlan(), filters: { assigneeIds: ['ghost'] } });
    expect(out.filters.assigneeIds).not.toContain(null);
    expect(out.filters.assigneeIds).toEqual([]);
  });

  it('falls back to a configured priority when the reference is missing', () => {
    const out = normalizeState({
      ...withPlan(),
      priorities: { urgent: { id: 'urgent', name: 'Urgent', order: 0 }, low: { id: 'low', name: 'Low', order: 1 } },
      tasks: { t1: { id: 't1', bucketId: 'b1', title: 'T', priority: 'nope' } },
    });
    expect(out.tasks.t1.priority).toBe('urgent');   // lowest order wins
  });

  it('falls back to the earliest plan when currentPlanId is unusable', () => {
    const out = normalizeState({
      ...bare(),
      plans: {
        late: { id: 'late', name: 'Late', createdAt: '2026-06-01T00:00:00.000Z' },
        early: { id: 'early', name: 'Early', createdAt: '2026-01-01T00:00:00.000Z' },
      },
      currentPlanId: 42,
    });
    expect(out.currentPlanId).toBe('early');
  });
});

describe('normalizeState — orphan recovery policy', () => {
  it('moves a task with an unresolvable bucket into Recovered items', () => {
    const out = normalizeState({ ...withPlan(), tasks: { t1: { id: 't1', bucketId: 'gone', title: 'Orphan' } } });
    expect(out.tasks.t1.bucketId).toBe(RECOVERY_BUCKET_ID);
    expect(out.tasks.t1.planId).toBe(RECOVERY_PLAN_ID);
    expect(out.plans[RECOVERY_PLAN_ID]).toBeDefined();
    expect(out.buckets[RECOVERY_BUCKET_ID].planId).toBe(RECOVERY_PLAN_ID);
  });

  it('keeps a bucket and its tasks together when only the plan is missing', () => {
    const out = normalizeState({
      ...bare(),
      buckets: { b1: { id: 'b1', planId: 'gone', name: 'Backlog' } },
      tasks: { t1: { id: 't1', bucketId: 'b1', title: 'Still here' } },
    });
    expect(out.buckets.b1.planId).toBe(RECOVERY_PLAN_ID);
    expect(out.tasks.t1.bucketId).toBe('b1');          // stays in its own bucket
    expect(out.tasks.t1.planId).toBe(RECOVERY_PLAN_ID); // bucket decides the plan
  });

  it('takes the plan from the bucket so a task cannot straddle two plans', () => {
    const out = normalizeState({
      ...withPlan(),
      plans: {
        p1: { id: 'p1', name: 'P1', createdAt: '2026-01-01T00:00:00.000Z' },
        p2: { id: 'p2', name: 'P2', createdAt: '2026-01-02T00:00:00.000Z' },
      },
      tasks: { t1: { id: 't1', planId: 'p2', bucketId: 'b1', title: 'T' } },
    });
    expect(out.tasks.t1.planId).toBe('p1');
  });

  it('never invents recovery records for a healthy workspace', () => {
    const out = normalizeState({ ...withPlan(), tasks: { t1: { id: 't1', bucketId: 'b1', title: 'T' } } });
    expect(out.plans[RECOVERY_PLAN_ID]).toBeUndefined();
    expect(out.buckets[RECOVERY_BUCKET_ID]).toBeUndefined();
  });

  it('does not drop orphaned tasks', () => {
    const out = normalizeState({
      ...bare(),
      tasks: { t1: { id: 't1', title: 'A' }, t2: { id: 't2', title: 'B' } },
    });
    expect(Object.keys(out.tasks).sort()).toEqual(['t1', 't2']);
  });
});

describe('normalizeState — canonical task shape', () => {
  const CANONICAL = [
    'id', 'planId', 'bucketId', 'title', 'description', 'priority', 'startDate', 'dueDate',
    'assigneeIds', 'labelIds', 'checklist', 'notesList', 'recurrence', 'recurrenceEnd',
    'meeting', 'completed', 'archived', 'order', 'createdAt', 'updatedAt',
  ];

  it('fills every canonical field from an almost-empty record', () => {
    const t = normalizeState({ ...withPlan(), tasks: { t1: {} } }).tasks.t1;
    for (const key of CANONICAL) expect(t, `missing ${key}`).toHaveProperty(key);
    expect(typeof t.title).toBe('string');
    expect(typeof t.description).toBe('string');
    expect(Array.isArray(t.assigneeIds)).toBe(true);
    expect(Array.isArray(t.labelIds)).toBe(true);
    expect(Array.isArray(t.checklist)).toBe(true);
    expect(Array.isArray(t.notesList)).toBe(true);
  });

  it('coerces non-boolean completed/archived', () => {
    const t = normalizeState({ ...withPlan(), tasks: { t1: { completed: 'yes', archived: 1 } } }).tasks.t1;
    expect(t.completed).toBe(true);
    expect(t.archived).toBe(true);
    const t2 = normalizeState({ ...withPlan(), tasks: { t1: { completed: null, archived: 0 } } }).tasks.t1;
    expect(t2.completed).toBe(false);
    expect(t2.archived).toBe(false);
  });

  it('replaces an invalid order with a finite number', () => {
    for (const bad of ['3', null, NaN, Infinity, {}]) {
      const t = normalizeState({ ...withPlan(), tasks: { t1: { order: bad } } }).tasks.t1;
      expect(Number.isFinite(t.order)).toBe(true);
    }
  });

  it('replaces unparseable timestamps but keeps valid ones', () => {
    const t = normalizeState({ ...withPlan(), tasks: { t1: { createdAt: 'not-a-date', updatedAt: '2026-01-02T00:00:00.000Z' } } }).tasks.t1;
    expect(Number.isNaN(Date.parse(t.createdAt))).toBe(false);
    expect(t.updatedAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('removes duplicate assignee and label ids', () => {
    const out = normalizeState({
      ...withPlan(),
      members: { m1: { id: 'm1', name: 'Alex' } },
      labels: { l1: { id: 'l1', name: 'L', color: '#fff' } },
      tasks: { t1: { id: 't1', bucketId: 'b1', assigneeIds: ['m1', 'm1'], labelIds: ['l1', 'l1', 'l1'] } },
    });
    expect(out.tasks.t1.assigneeIds).toEqual(['m1']);
    expect(out.tasks.t1.labelIds).toEqual(['l1']);
  });

  it('de-duplicates a legacy assigneeId that is already in the list', () => {
    const out = normalizeState({
      ...withPlan(),
      members: { m1: { id: 'm1', name: 'Alex' } },
      tasks: { t1: { id: 't1', bucketId: 'b1', assigneeId: 'm1', assigneeIds: ['m1'] } },
    });
    expect(out.tasks.t1.assigneeIds).toEqual(['m1']);
  });
});

describe('normalizeState — dates', () => {
  it.each(['2026-13-01', '2026-02-31', '2026-1-1', 'yesterday', '', '2026-01-01T00:00:00Z', 42, null])(
    'nulls the impossible or malformed date %p', (bad) => {
      const t = normalizeState({ ...withPlan(), tasks: { t1: { startDate: bad, dueDate: bad } } }).tasks.t1;
      expect(t.startDate).toBeNull();
      expect(t.dueDate).toBeNull();
    });

  it('keeps real calendar dates, including a leap day', () => {
    const t = normalizeState({ ...withPlan(), tasks: { t1: { startDate: '2024-02-29', dueDate: '2026-12-31' } } }).tasks.t1;
    expect(t.startDate).toBe('2024-02-29');
    expect(t.dueDate).toBe('2026-12-31');
  });

  it('applies the same rule to filter date bounds', () => {
    const f = normalizeState({ ...bare(), filters: { dueDateStart: '2026-02-31', dueDateEnd: '2026-03-01' } }).filters;
    expect(f.dueDateStart).toBeNull();
    expect(f.dueDateEnd).toBe('2026-03-01');
  });
});

describe('normalizeState — nested values', () => {
  it('repairs malformed checklist entries and drops non-objects', () => {
    const t = normalizeState({ ...withPlan(), tasks: { t1: {
      checklist: [null, 'x', 5, { text: 42 }, { id: 'c9', text: 'ok', completed: 'yes' }],
    } } }).tasks.t1;
    expect(t.checklist).toHaveLength(2);
    expect(t.checklist[0]).toMatchObject({ text: '', completed: false });
    expect(typeof t.checklist[0].id).toBe('string');
    expect(t.checklist[1]).toMatchObject({ id: 'c9', text: 'ok', completed: true });
  });

  it('repairs malformed notes', () => {
    const t = normalizeState({ ...withPlan(), tasks: { t1: {
      notesList: [null, { text: null, authorName: 7, createdAt: 'nope' }],
    } } }).tasks.t1;
    expect(t.notesList).toHaveLength(1);
    expect(t.notesList[0].text).toBe('');
    expect(t.notesList[0].authorName).toBe('Unknown');
    expect(Number.isNaN(Date.parse(t.notesList[0].createdAt))).toBe(false);
  });

  it('treats a non-array checklist/notesList as empty', () => {
    const t = normalizeState({ ...withPlan(), tasks: { t1: { checklist: 'x', notesList: 9 } } }).tasks.t1;
    expect(t.checklist).toEqual([]);
    expect(t.notesList).toEqual([]);
  });

  it.each([null, 'weekly-ish', 42, {}, 'DAILY'])('nulls the unsupported recurrence %p', (bad) => {
    expect(normalizeState({ ...withPlan(), tasks: { t1: { recurrence: bad } } }).tasks.t1.recurrence).toBeNull();
  });

  it('keeps supported recurrences', () => {
    for (const r of ['daily', 'weekly', 'monthly']) {
      expect(normalizeState({ ...withPlan(), tasks: { t1: { recurrence: r } } }).tasks.t1.recurrence).toBe(r);
    }
  });

  it('nulls a recurrenceEnd the reducer could not advance', () => {
    for (const bad of [{ type: 'after' }, { type: 'after', remaining: 0 }, { type: 'on' }, { type: 'on', date: '2026-02-31' }, { type: 'x' }, 7]) {
      expect(normalizeState({ ...withPlan(), tasks: { t1: { recurrenceEnd: bad } } }).tasks.t1.recurrenceEnd).toBeNull();
    }
  });

  it('keeps valid recurrenceEnd shapes', () => {
    const after = normalizeState({ ...withPlan(), tasks: { t1: { recurrenceEnd: { type: 'after', remaining: 3 } } } }).tasks.t1;
    expect(after.recurrenceEnd).toEqual({ type: 'after', remaining: 3 });
    const on = normalizeState({ ...withPlan(), tasks: { t1: { recurrenceEnd: { type: 'on', date: '2026-06-30' } } } }).tasks.t1;
    expect(on.recurrenceEnd).toEqual({ type: 'on', date: '2026-06-30' });
  });

  it('nulls a non-object meeting but repairs an object one', () => {
    expect(normalizeState({ ...withPlan(), tasks: { t1: { meeting: 'x' } } }).tasks.t1.meeting).toBeNull();
    const m = normalizeState({ ...withPlan(), tasks: { t1: { meeting: { subject: 7, durationMinutes: -5, attendeeIds: 'x' } } } }).tasks.t1.meeting;
    expect(m.subject).toBe('');
    expect(m.durationMinutes).toBeGreaterThanOrEqual(1);
    expect(m.attendeeIds).toEqual([]);
    expect(m.start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});

describe('normalizeState — purity and idempotence', () => {
  const messy = () => ({
    plans: { p1: { id: 'legacy-plan', name: 7 }, junk: null },
    buckets: { b1: { id: 'b1', planId: 'legacy-plan' } },
    members: { m1: { id: 'legacy-member' } },
    labels: { l1: { id: 'l1' } },
    priorities: {},
    tasks: {
      t1: { id: 't1', bucketId: 'b1', assigneeIds: ['legacy-member', 'legacy-member'], labelIds: ['l1', 'ghost'],
            startDate: '2026-02-31', order: 'x', completed: 'yes',
            checklist: [null, { text: 'a' }], meeting: { subject: 'S' } },
      orphan: { id: 'orphan', bucketId: 'nowhere' },
    },
    filters: { assigneeIds: [null, 'legacy-member'], completionStatus: 'bogus' },
    currentPlanId: 'legacy-plan',
    currentView: 5,
  });

  it('is idempotent — normalizing twice equals normalizing once', () => {
    const once = normalizeState(messy());
    const twice = normalizeState(once);
    expect(twice).toEqual(once);
  });

  it('creates no additional recovery records on repeated normalization', () => {
    const once = normalizeState(messy());
    const twice = normalizeState(normalizeState(once));
    expect(Object.keys(twice.plans).sort()).toEqual(Object.keys(once.plans).sort());
    expect(Object.keys(twice.buckets).sort()).toEqual(Object.keys(once.buckets).sort());
  });

  it('does not mutate the supplied input', () => {
    const input = messy();
    const snapshot = JSON.parse(JSON.stringify(input));
    normalizeState(input);
    expect(input).toEqual(snapshot);
  });

  it('does not write through to a frozen input', () => {
    expect(() => normalizeState(deepFreeze(messy()))).not.toThrow();
  });
});

describe('migrate — malformed backups at every supported version', () => {
  it.each([1, 2, 3, 4])('survives a v%i backup whose tasks contain null and primitives', (version) => {
    const state = {
      ...withPlan(),
      tasks: { good: { id: 'good', bucketId: 'b1', title: 'Fine' }, bad1: null, bad2: 7, bad3: 'x' },
    };
    const out = migrate({ version, state });
    expect(out).not.toBeNull();
    expect(out.tasks.good).toBeDefined();
    expect(out.tasks.bad1).toBeUndefined();
  });

  it.each([1, 2, 3, 4])('survives a v%i backup whose tasks slice is not an object', (version) => {
    for (const bad of [null, 'x', 7, [{ id: 't1' }]]) {
      const out = migrate({ version, state: { ...withPlan(), tasks: bad } });
      expect(out).not.toBeNull();
      expect(validateState(out)).toBe(true);
    }
  });

  it('rejects rather than throws on a wrapper it cannot understand', () => {
    for (const bad of [null, undefined, 7, 'x', [], {}, { version: 'x', state: {} }, { version: 99, state: {} }, { version: 4 }, { version: 4, state: null }]) {
      expect(() => migrate(bad)).not.toThrow();
      expect(migrate(bad)).toBeNull();
    }
  });

  it('carries a malformed v1 backup all the way to the current schema', () => {
    const out = migrate({ version: 1, state: {
      plans: { p1: { id: 'p1', name: 'Old' } },
      buckets: { b1: { id: 'b1', planId: 'p1' } },
      tasks: { t1: { id: 't1', bucketId: 'b1', assigneeId: 'm1' }, broken: null },
      members: { m1: { id: 'm1', name: 'Alex' } },
      labels: {}, filters: {}, currentView: 'board',
    } });
    expect(out.tasks.t1.assigneeIds).toEqual(['m1']);
    expect(out.tasks.broken).toBeUndefined();
    expect(Object.keys(out.priorities).length).toBeGreaterThan(0);
    expect(out.tasks.t1.meeting).toBeNull();
  });

  it('leaves SCHEMA_VERSION at 4 — stricter repair is not a schema change', () => {
    expect(SCHEMA_VERSION).toBe(4);
  });
});
