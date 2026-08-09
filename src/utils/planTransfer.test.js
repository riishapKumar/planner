import { describe, it, expect } from 'vitest';
import { buildPlanBundle, validatePlanBundle, transformPlanBundle } from './planTransfer';
import { SCHEMA_VERSION } from '../context/PlannerContext';

const makeBundle = () => ({
  type: 'planner-plan',
  version: SCHEMA_VERSION,
  plan: { id: 'p1', name: 'Roadmap', color: '#111' },
  buckets: [
    { id: 'b1', planId: 'p1', name: 'Todo', order: 0 },
    { id: 'b2', planId: 'p1', name: 'Done', order: 1 },
  ],
  tasks: [
    { id: 't1', planId: 'p1', bucketId: 'b1', title: 'A', assigneeIds: ['m1'], labelIds: ['l1', 'l2'], completed: false, checklist: [{ id: 'c1', text: 'x', completed: true }] },
    { id: 't2', planId: 'p1', bucketId: 'b2', title: 'B', assigneeIds: [], labelIds: [], completed: true, checklist: [] },
  ],
  members: [{ id: 'm1', name: 'Alice' }],
  labels: [{ id: 'l1', name: 'FE', color: '#00f' }, { id: 'l2', name: 'BE', color: '#0f0' }],
});

// Deterministic id generator for tests.
const makeGen = () => { let n = 0; return () => `new-${++n}`; };

describe('validatePlanBundle', () => {
  it('accepts a well-formed bundle', () => {
    expect(validatePlanBundle(makeBundle())).toBe(true);
  });

  it('rejects a wrong type', () => {
    expect(validatePlanBundle({ ...makeBundle(), type: 'planner-backup' })).toBe(false);
  });

  it('rejects a wrong version', () => {
    expect(validatePlanBundle({ ...makeBundle(), version: SCHEMA_VERSION + 99 })).toBe(false);
  });

  it('rejects a malformed bundle (arrays missing / wrong types)', () => {
    expect(validatePlanBundle({ ...makeBundle(), buckets: 'nope' })).toBe(false);
    expect(validatePlanBundle({ ...makeBundle(), plan: null })).toBe(false);
    expect(validatePlanBundle({ type: 'planner-plan', version: SCHEMA_VERSION })).toBe(false);
    expect(validatePlanBundle(null)).toBe(false);
  });
});

describe('transformPlanBundle', () => {
  it('regenerates every id — no source id survives in the output', () => {
    const out = transformPlanBundle(makeBundle(), makeGen());
    const sourceIds = ['p1', 'b1', 'b2', 't1', 't2', 'm1', 'l1', 'l2'];
    const outIds = [
      out.plan.id,
      ...out.buckets.map(b => b.id),
      ...out.tasks.map(t => t.id),
      ...out.members.map(m => m.id),
      ...out.labels.map(l => l.id),
    ];
    sourceIds.forEach(id => expect(outIds).not.toContain(id));
  });

  it('rewires planId on plan, buckets, and tasks to the new plan id', () => {
    const out = transformPlanBundle(makeBundle(), makeGen());
    out.buckets.forEach(b => expect(b.planId).toBe(out.plan.id));
    out.tasks.forEach(t => expect(t.planId).toBe(out.plan.id));
  });

  it('rewires task.bucketId to the new bucket id', () => {
    const out = transformPlanBundle(makeBundle(), makeGen());
    // first task referenced bucket b1 (the first bucket)
    expect(out.tasks[0].bucketId).toBe(out.buckets[0].id);
    expect(out.tasks[1].bucketId).toBe(out.buckets[1].id);
  });

  it('rewires task.assigneeIds to the new member ids; empty stays empty', () => {
    const out = transformPlanBundle(makeBundle(), makeGen());
    expect(out.tasks[0].assigneeIds).toEqual([out.members[0].id]);
    expect(out.tasks[1].assigneeIds).toEqual([]);
  });

  it('rewires every assignee on a multi-assignee task', () => {
    const bundle = makeBundle();
    bundle.tasks[0].assigneeIds = ['m1', 'm2'];
    bundle.members = [{ id: 'm1', name: 'A' }, { id: 'm2', name: 'B' }];
    const out = transformPlanBundle(bundle, makeGen());
    const newIds = out.members.map(m => m.id);
    expect(out.tasks[0].assigneeIds).toHaveLength(2);
    out.tasks[0].assigneeIds.forEach(id => expect(newIds).toContain(id));
    // No source id survives the transform.
    expect(out.tasks[0].assigneeIds).not.toContain('m1');
  });

  // Older per-plan bundles carry a single assigneeId; importing one must not
  // silently drop the person.
  it('upgrades a v3 bundle\'s single assigneeId into the list', () => {
    const bundle = makeBundle();
    delete bundle.tasks[0].assigneeIds;
    bundle.tasks[0].assigneeId = 'm1';
    const out = transformPlanBundle(bundle, makeGen());
    expect(out.tasks[0].assigneeIds).toEqual([out.members[0].id]);
    expect(out.tasks[0]).not.toHaveProperty('assigneeId');
  });

  it('rewires task.labelIds to the new label ids', () => {
    const out = transformPlanBundle(makeBundle(), makeGen());
    expect(out.tasks[0].labelIds).toEqual(out.labels.map(l => l.id));
    expect(out.tasks[1].labelIds).toEqual([]);
  });

  it('creates all bundled members and labels', () => {
    const out = transformPlanBundle(makeBundle(), makeGen());
    expect(out.members).toHaveLength(1);
    expect(out.labels).toHaveLength(2);
  });

  it('keeps non-id task fields (completed, checklist) as-is', () => {
    const out = transformPlanBundle(makeBundle(), makeGen());
    expect(out.tasks[1].completed).toBe(true);
    expect(out.tasks[0].checklist).toEqual([{ id: 'c1', text: 'x', completed: true }]);
  });

  it('produces independent copies on repeated transforms (no id collisions)', () => {
    const b = makeBundle();
    const a1 = transformPlanBundle(b, makeGen());
    const a2 = transformPlanBundle(b, () => `other-${Math.random()}`);
    expect(a1.plan.id).not.toBe(a2.plan.id);
  });
});

describe('buildPlanBundle', () => {
  const state = {
    plans: { p1: { id: 'p1', name: 'R' }, p2: { id: 'p2', name: 'Other' } },
    buckets: { b1: { id: 'b1', planId: 'p1' }, bx: { id: 'bx', planId: 'p2' } },
    tasks: {
      t1: { id: 't1', planId: 'p1', bucketId: 'b1', assigneeIds: ['m1'], labelIds: ['l1'] },
      tarch: { id: 'tarch', planId: 'p1', bucketId: 'b1', assigneeIds: ['m2'], labelIds: ['l2'], archived: true },
      tx: { id: 'tx', planId: 'p2', bucketId: 'bx', assigneeIds: ['m3'], labelIds: ['l3'] },
    },
    members: { m1: { id: 'm1' }, m2: { id: 'm2' }, m3: { id: 'm3' } },
    labels: { l1: { id: 'l1' }, l2: { id: 'l2' }, l3: { id: 'l3' } },
  };

  it('wraps with the per-plan type and version', () => {
    const bundle = buildPlanBundle(state, 'p1');
    expect(bundle.type).toBe('planner-plan');
    expect(bundle.version).toBe(SCHEMA_VERSION);
    expect(bundle.plan.id).toBe('p1');
  });

  it('includes the plan\'s own buckets and ALL its tasks, including archived ones', () => {
    const bundle = buildPlanBundle(state, 'p1');
    expect(bundle.buckets.map(b => b.id)).toEqual(['b1']);
    expect(bundle.tasks.map(t => t.id).sort()).toEqual(['t1', 'tarch']);
    // the archived flag travels with the task
    expect(bundle.tasks.find(t => t.id === 'tarch').archived).toBe(true);
  });

  it('does not include tasks/buckets from other plans', () => {
    const bundle = buildPlanBundle(state, 'p1');
    expect(bundle.buckets.map(b => b.id)).not.toContain('bx');
    expect(bundle.tasks.map(t => t.id)).not.toContain('tx');
  });

  it('bundles members and labels referenced by ANY of the plan\'s tasks (incl. archived)', () => {
    const bundle = buildPlanBundle(state, 'p1');
    // m2/l2 are only referenced by the archived task — they must still be bundled
    expect(bundle.members.map(m => m.id).sort()).toEqual(['m1', 'm2']);
    expect(bundle.labels.map(l => l.id).sort()).toEqual(['l1', 'l2']);
    // m3/l3 belong to the other plan and must not appear
    expect(bundle.members.map(m => m.id)).not.toContain('m3');
    expect(bundle.labels.map(l => l.id)).not.toContain('l3');
  });
});

describe('transformPlanBundle — archived tasks', () => {
  it('preserves archived:true and regenerates the id', () => {
    const bundle = {
      type: 'planner-plan', version: SCHEMA_VERSION,
      plan: { id: 'p1', name: 'P' },
      buckets: [{ id: 'b1', planId: 'p1', name: 'B', order: 0 }],
      tasks: [{ id: 'ta', planId: 'p1', bucketId: 'b1', title: 'Archived one', assigneeIds: [], labelIds: [], archived: true }],
      members: [],
      labels: [],
    };
    const out = transformPlanBundle(bundle, makeGen());
    expect(out.tasks).toHaveLength(1);
    expect(out.tasks[0].archived).toBe(true);
    expect(out.tasks[0].id).not.toBe('ta');
    expect(out.tasks[0].bucketId).toBe(out.buckets[0].id);
  });
});

// ── Review fixes: record-level validation + import normalization ───────────

describe('validatePlanBundle — record-level checks', () => {
  it('rejects a plan missing a name', () => {
    const b = makeBundle();
    delete b.plan.name;
    expect(validatePlanBundle(b)).toBe(false);
  });

  it('rejects a task missing a title (would crash search later)', () => {
    const b = makeBundle();
    delete b.tasks[0].title;
    expect(validatePlanBundle(b)).toBe(false);
  });

  it('rejects records without string ids', () => {
    const b = makeBundle();
    b.members[0] = { name: 'No id' };
    expect(validatePlanBundle(b)).toBe(false);
  });

  it('accepts an older version-1 bundle (shape-stable)', () => {
    expect(validatePlanBundle({ ...makeBundle(), version: 1 })).toBe(true);
  });
});

describe('transformPlanBundle — normalization', () => {
  it('defaults a missing plan.createdAt (Sidebar sorts by it)', () => {
    const b = makeBundle();
    delete b.plan.createdAt;
    const out = transformPlanBundle(b, makeGen());
    expect(typeof out.plan.createdAt).toBe('string');
  });

  it('routes a task with an unresolvable bucketId to a real bucket, never null', () => {
    const b = makeBundle();
    b.tasks[0].bucketId = 'missing-bucket';
    const out = transformPlanBundle(b, makeGen());
    expect(out.tasks[0].bucketId).toBe(out.buckets[0].id);
  });

  it('synthesizes an "Imported" bucket when the bundle has tasks but no buckets', () => {
    const b = makeBundle();
    b.buckets = [];
    const out = transformPlanBundle(b, makeGen());
    expect(out.buckets).toHaveLength(1);
    expect(out.tasks.every(t => t.bucketId === out.buckets[0].id)).toBe(true);
  });

  it('defaults missing createdAt/updatedAt/checklist on tasks', () => {
    const b = makeBundle();
    delete b.tasks[0].updatedAt;
    delete b.tasks[0].checklist;
    const out = transformPlanBundle(b, makeGen());
    expect(typeof out.tasks[0].updatedAt).toBe('string');
    expect(Array.isArray(out.tasks[0].checklist)).toBe(true);
  });
});
