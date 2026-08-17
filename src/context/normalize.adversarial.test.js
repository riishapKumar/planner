import { describe, it, expect } from 'vitest';
import { normalizeState } from './normalize';
import { migrate } from './PlannerContext';

// Adversarial cases from the Phase 0A review. Each one is a state a hand-edited
// or partially-repaired v5 file can actually reach.

const NOW = '2026-06-15T12:00:00.000Z';
const N = (s) => normalizeState(s, { now: NOW });

const base = () => ({
  plans: {}, buckets: {}, tasks: {}, members: {}, labels: {}, priorities: {},
  filters: {}, currentView: 'board', currentPlanId: null,
});

// The invariants that must hold after ANY normalization.
function assertInvariants(out) {
  for (const b of Object.values(out.buckets)) {
    expect(out.plans[b.planId], `bucket ${b.id} → missing plan ${b.planId}`).toBeDefined();
  }
  for (const t of Object.values(out.tasks)) {
    expect(out.buckets[t.bucketId], `task ${t.id} → missing bucket ${t.bucketId}`).toBeDefined();
    expect(t.planId, `task ${t.id} plan disagrees with its bucket`).toBe(out.buckets[t.bucketId].planId);
  }
  // At most one generated container of each kind survives.
  expect(Object.values(out.plans).filter(p => p.recovered).length).toBeLessThanOrEqual(1);
  expect(Object.values(out.buckets).filter(b => b.recovered).length).toBeLessThanOrEqual(1);
}

describe('adversarial — recovery container invariants', () => {
  it('recovered bucket pointing at an ORDINARY user plan', () => {
    const state = {
      ...base(),
      plans: {
        real: { id: 'real', name: 'Real plan', createdAt: '2026-01-01T00:00:00.000Z' },
        rec: { id: 'rec', name: 'Recovered items', recovered: true, createdAt: '2026-01-02T00:00:00.000Z' },
      },
      // Marked as a recovery container, but living in the user's ordinary plan.
      buckets: { stray: { id: 'stray', planId: 'real', name: 'Marked bucket', recovered: true, order: 0 } },
      tasks: { orphan: { id: 'orphan', bucketId: 'vanished', title: 'Orphan' } },
    };
    const once = N(state);
    assertInvariants(once);
    expect(N(once)).toEqual(once);
  });

  it('recovered bucket pointing at a MISSING plan', () => {
    const state = {
      ...base(),
      plans: { rec: { id: 'rec', name: 'Recovered items', recovered: true, createdAt: '2026-01-02T00:00:00.000Z' } },
      buckets: { ghostb: { id: 'ghostb', planId: 'gone', name: 'Marked bucket', recovered: true, order: 0 } },
      tasks: { orphan: { id: 'orphan', bucketId: 'vanished', title: 'Orphan' } },
    };
    const once = N(state);
    assertInvariants(once);
    expect(N(once)).toEqual(once);
  });

  it('MULTIPLE recovered plans and buckets', () => {
    const state = {
      ...base(),
      plans: {
        recA: { id: 'recA', name: 'Recovered items', recovered: true, createdAt: '2026-01-01T00:00:00.000Z' },
        recB: { id: 'recB', name: 'Recovered items', recovered: true, createdAt: '2026-01-02T00:00:00.000Z' },
      },
      buckets: {
        rb1: { id: 'rb1', planId: 'recA', name: 'Recovered tasks', recovered: true, order: 0 },
        rb2: { id: 'rb2', planId: 'recB', name: 'Recovered tasks', recovered: true, order: 0 },
      },
      tasks: { orphan: { id: 'orphan', bucketId: 'vanished', title: 'Orphan' } },
    };
    const once = N(state);
    assertInvariants(once);
    // Nothing is deleted — the extras survive as ordinary records.
    expect(Object.keys(once.plans).sort()).toEqual(expect.arrayContaining(['recA', 'recB']));
    expect(Object.keys(once.buckets).sort()).toEqual(expect.arrayContaining(['rb1', 'rb2']));
    expect(N(once)).toEqual(once);
  });

  it('recovered plan is ARCHIVED when a new orphan arrives', () => {
    const state = {
      ...base(),
      plans: { rec: { id: 'rec', name: 'Recovered items', recovered: true, archived: true, createdAt: '2026-01-01T00:00:00.000Z' } },
      buckets: { rb: { id: 'rb', planId: 'rec', name: 'Recovered tasks', recovered: true, order: 0 } },
      tasks: { orphan: { id: 'orphan', bucketId: 'vanished', title: 'Orphan' } },
    };
    const once = N(state);
    assertInvariants(once);
    // The newly recovered task must be reachable — not stranded on an archived plan.
    expect(once.plans[once.tasks.orphan.planId].archived).toBe(false);
    expect(once.plans.rec.archived).toBe(true);   // the user's archive decision stands
    expect(N(once)).toEqual(once);
  });

  it('marker on the PLAN only', () => {
    const state = {
      ...base(),
      plans: { rec: { id: 'rec', name: 'Recovered items', recovered: true, createdAt: '2026-01-01T00:00:00.000Z' } },
      tasks: { orphan: { id: 'orphan', bucketId: 'vanished', title: 'Orphan' } },
    };
    const once = N(state);
    assertInvariants(once);
    expect(once.tasks.orphan.planId).toBe('rec');   // reuses the marked plan
    expect(N(once)).toEqual(once);
  });

  it('marker on the BUCKET only', () => {
    const state = {
      ...base(),
      plans: { real: { id: 'real', name: 'Real plan', createdAt: '2026-01-01T00:00:00.000Z' } },
      buckets: { rb: { id: 'rb', planId: 'real', name: 'Marked bucket', recovered: true, order: 0 } },
      tasks: { orphan: { id: 'orphan', bucketId: 'vanished', title: 'Orphan' } },
    };
    const once = N(state);
    assertInvariants(once);
    expect(once.plans.real.recovered).toBeUndefined();   // user plan not repurposed
    expect(N(once)).toEqual(once);
  });

  it('a newly recovered task is always reachable through an active plan', () => {
    const out = N({ ...base(), tasks: { orphan: { id: 'orphan', bucketId: 'nope', title: 'Orphan' } } });
    assertInvariants(out);
    expect(out.plans[out.tasks.orphan.planId].archived).toBe(false);
  });
});

describe('adversarial — v4→v5 marker sanitization', () => {
  it('a v4 user plan carrying recovered:true does not become a system container', () => {
    const out = migrate({ version: 4, state: {
      ...base(),
      // `recovered` had no meaning in v4 — a hand-edited file could carry it.
      plans: { mine: { id: 'mine', name: 'My plan', recovered: true, createdAt: '2026-01-01T00:00:00.000Z' } },
      buckets: { mineb: { id: 'mineb', planId: 'mine', name: 'My bucket', recovered: true, order: 0 } },
      tasks: { orphan: { id: 'orphan', bucketId: 'vanished', title: 'Orphan' } },
    } }, { now: NOW });

    assertInvariants(out);
    expect(out.plans.mine.recovered).toBeUndefined();
    expect(out.plans.mine.name).toBe('My plan');
    expect(out.buckets.mineb.recovered).toBeUndefined();
    // A separate, genuinely generated container took the orphan.
    expect(out.tasks.orphan.planId).not.toBe('mine');
    expect(out.plans[out.tasks.orphan.planId].recovered).toBe(true);
  });
});

describe('adversarial — unique nested ids', () => {
  const idsOf = (list) => list.map(x => x.id);

  it('repairs duplicate EXPLICIT checklist ids', () => {
    const t = N({ ...base(), tasks: { t1: { checklist: [{ id: 'c', text: 'a' }, { id: 'c', text: 'b' }] } } }).tasks.t1;
    expect(new Set(idsOf(t.checklist)).size).toBe(2);
  });

  it('repairs duplicate EXPLICIT note ids', () => {
    const t = N({ ...base(), tasks: { t1: { notesList: [{ id: 'n', text: 'a' }, { id: 'n', text: 'b' }] } } }).tasks.t1;
    expect(new Set(idsOf(t.notesList)).size).toBe(2);
  });

  it('repairs three identical ids', () => {
    const t = N({ ...base(), tasks: { t1: { checklist: [{ id: 'x' }, { id: 'x' }, { id: 'x' }] } } }).tasks.t1;
    expect(new Set(idsOf(t.checklist)).size).toBe(3);
  });

  it('a missing id cannot collide with an explicit generated-looking id', () => {
    const t = N({ ...base(), tasks: { t1: { checklist: [{ text: 'no id' }, { id: 'check-0', text: 'explicit' }] } } }).tasks.t1;
    expect(new Set(idsOf(t.checklist)).size).toBe(2);
  });

  it('legacy notes plus an existing note-legacy id stay distinct', () => {
    const t = N({ ...base(), tasks: { t1: {
      notes: 'legacy text',
      notesList: [{ id: 'note-legacy', text: 'already here' }],
    } } }).tasks.t1;
    expect(t.notesList).toHaveLength(2);
    expect(new Set(idsOf(t.notesList)).size).toBe(2);
    expect(t.notesList.map(n => n.text).sort()).toEqual(['already here', 'legacy text']);
  });

  it('is idempotent after repairing duplicates', () => {
    const state = { ...base(), tasks: { t1: {
      checklist: [{ id: 'c' }, { id: 'c' }, { text: 'no id' }],
      notes: 'legacy',
      notesList: [{ id: 'note-legacy' }, { id: 'note-legacy' }],
    } } };
    const once = N(state);
    expect(N(once)).toEqual(once);
  });
});

describe('adversarial — active current plan', () => {
  const plans = () => ({
    arch: { id: 'arch', name: 'Archived', archived: true, createdAt: '2026-01-01T00:00:00.000Z' },
    live: { id: 'live', name: 'Active', createdAt: '2026-05-01T00:00:00.000Z' },
  });

  it('valid but ARCHIVED currentPlanId moves to the earliest active plan', () => {
    expect(N({ ...base(), plans: plans(), currentPlanId: 'arch' }).currentPlanId).toBe('live');
  });

  it('keeps an archived plan when nothing active exists', () => {
    const only = { arch: { id: 'arch', name: 'Archived', archived: true, createdAt: '2026-01-01T00:00:00.000Z' } };
    expect(N({ ...base(), plans: only, currentPlanId: 'arch' }).currentPlanId).toBe('arch');
  });

  it('an alias resolving to an archived plan also moves to the active one', () => {
    const out = N({
      ...base(),
      plans: { arch: { id: 'legacy-arch', name: 'Archived', archived: true, createdAt: '2026-01-01T00:00:00.000Z' }, live: { id: 'live', name: 'Active', createdAt: '2026-05-01T00:00:00.000Z' } },
      currentPlanId: 'legacy-arch',
    });
    expect(out.currentPlanId).toBe('live');
  });

  it('a generated recovery plan is an acceptable active target', () => {
    const out = N({ ...base(), tasks: { orphan: { id: 'orphan', bucketId: 'nope', title: 'Orphan' } } });
    expect(out.currentPlanId).toBe(out.tasks.orphan.planId);
    expect(out.plans[out.currentPlanId].archived).toBe(false);
  });
});

describe('adversarial — deterministic default when `now` is omitted', () => {
  const damaged = () => ({ ...base(), tasks: { t1: { id: 't1', createdAt: 'garbage', notesList: [{ text: 'n' }] } } });

  it('produces identical output under two system dates with NO `now` supplied', () => {
    const realNow = Date.now;
    const RealDate = global.Date;
    const pin = (iso) => {
      const fixed = new RealDate(iso).getTime();
      global.Date = class extends RealDate {
        constructor(...args) { return args.length ? new RealDate(...args) : new RealDate(fixed); }
        static now() { return fixed; }
      };
    };
    try {
      pin('2020-05-05T05:05:05.000Z');
      const a = normalizeState(damaged());
      pin('2031-12-31T23:59:59.000Z');
      const b = normalizeState(damaged());
      expect(b).toEqual(a);
    } finally {
      global.Date = RealDate;
      Date.now = realNow;
    }
  });

  it('an invalid `now` is also deterministic', () => {
    const a = normalizeState(damaged(), { now: 'not-a-date' });
    const b = normalizeState(damaged(), { now: 12345 });
    expect(b).toEqual(a);
  });
});
