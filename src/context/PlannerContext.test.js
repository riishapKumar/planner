import { describe, it, expect, beforeEach } from 'vitest';
import { format, addDays } from 'date-fns';
import { reducer, computePlanStats, undoable, migrate, normalizeState } from './PlannerContext';

// Minimal known state — tests never touch generateSeedData
function makeState() {
  return {
    plans: {
      p1: { id: 'p1', name: 'Plan 1', color: '#111' },
      p2: { id: 'p2', name: 'Plan 2', color: '#222' },
    },
    buckets: {
      b1: { id: 'b1', planId: 'p1', name: 'Bucket 1', order: 0 },
      b2: { id: 'b2', planId: 'p1', name: 'Bucket 2', order: 1 },
    },
    tasks: {
      t1: { id: 't1', planId: 'p1', bucketId: 'b1', title: 'Task 1', assigneeIds: ['m1'], labelIds: ['l1'], priority: 'medium', order: 0, completed: false, updatedAt: '2026-01-01T00:00:00.000Z' },
      t2: { id: 't2', planId: 'p1', bucketId: 'b1', title: 'Task 2', assigneeIds: [],  labelIds: [],        priority: 'high',   order: 1, completed: false, updatedAt: '2026-01-01T00:00:00.000Z' },
      t3: { id: 't3', planId: 'p1', bucketId: 'b2', title: 'Task 3', assigneeIds: ['m1'], labelIds: ['l1','l2'], priority: 'medium', order: 0, completed: false, updatedAt: '2026-01-01T00:00:00.000Z' },
    },
    members: {
      m1: { id: 'm1', name: 'Alice' },
    },
    labels: {
      l1: { id: 'l1', name: 'Frontend', color: '#blue' },
      l2: { id: 'l2', name: 'Backend',  color: '#green' },
    },
    priorities: {
      medium: { id: 'medium', name: 'Medium', color: '#3b82f6', order: 0 },
      high:   { id: 'high',   name: 'High',   color: '#ef4444', order: 1 },
    },
    filters: { search: '', priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all' },
    currentView: 'board',
    currentPlanId: 'p1',
    darkMode: false,
    sidebarCollapsed: false,
  };
}

let state;
beforeEach(() => { state = makeState(); });

// ── Plans ──────────────────────────────────────────────────────────────────

describe('CREATE_PLAN', () => {
  it('adds the plan and switches to it', () => {
    const p = { id: 'p3', name: 'Plan 3', color: '#333' };
    const next = reducer(state, { type: 'CREATE_PLAN', payload: p });
    expect(next.plans.p3).toEqual(p);
    expect(next.currentPlanId).toBe('p3');
    expect(next.currentView).toBe('board');
  });
});

describe('UPDATE_PLAN', () => {
  it('merges new fields without touching others', () => {
    const next = reducer(state, { type: 'UPDATE_PLAN', payload: { id: 'p1', name: 'Renamed' } });
    expect(next.plans.p1.name).toBe('Renamed');
    expect(next.plans.p1.color).toBe('#111');
  });
});

describe('DELETE_PLAN', () => {
  it('removes the plan', () => {
    const next = reducer(state, { type: 'DELETE_PLAN', payload: 'p1' });
    expect(next.plans.p1).toBeUndefined();
  });

  it('cascades — removes all buckets belonging to that plan', () => {
    const next = reducer(state, { type: 'DELETE_PLAN', payload: 'p1' });
    expect(next.buckets.b1).toBeUndefined();
    expect(next.buckets.b2).toBeUndefined();
  });

  it('cascades — removes all tasks belonging to that plan', () => {
    const next = reducer(state, { type: 'DELETE_PLAN', payload: 'p1' });
    expect(next.tasks.t1).toBeUndefined();
    expect(next.tasks.t2).toBeUndefined();
    expect(next.tasks.t3).toBeUndefined();
  });

  it('updates currentPlanId to the next available plan', () => {
    const next = reducer(state, { type: 'DELETE_PLAN', payload: 'p1' });
    expect(next.currentPlanId).toBe('p2');
  });

  it('sets currentPlanId to null when no plans remain', () => {
    const s1 = reducer(state, { type: 'DELETE_PLAN', payload: 'p1' });
    const s2 = reducer(s1,    { type: 'DELETE_PLAN', payload: 'p2' });
    expect(s2.currentPlanId).toBeNull();
  });
});

// ── Buckets ────────────────────────────────────────────────────────────────

describe('CREATE_BUCKET', () => {
  it('adds the bucket', () => {
    const b = { id: 'b3', planId: 'p1', name: 'Bucket 3', order: 2 };
    const next = reducer(state, { type: 'CREATE_BUCKET', payload: b });
    expect(next.buckets.b3).toEqual(b);
  });
});

describe('UPDATE_BUCKET', () => {
  it('merges new fields', () => {
    const next = reducer(state, { type: 'UPDATE_BUCKET', payload: { id: 'b1', name: 'Renamed' } });
    expect(next.buckets.b1.name).toBe('Renamed');
    expect(next.buckets.b1.planId).toBe('p1');
  });
});

describe('DELETE_BUCKET', () => {
  it('removes the bucket', () => {
    const next = reducer(state, { type: 'DELETE_BUCKET', payload: 'b1' });
    expect(next.buckets.b1).toBeUndefined();
  });

  it('cascades — removes tasks in that bucket', () => {
    const next = reducer(state, { type: 'DELETE_BUCKET', payload: 'b1' });
    expect(next.tasks.t1).toBeUndefined();
    expect(next.tasks.t2).toBeUndefined();
  });

  it('does not remove tasks in other buckets', () => {
    const next = reducer(state, { type: 'DELETE_BUCKET', payload: 'b1' });
    expect(next.tasks.t3).toBeDefined();
  });
});

describe('REORDER_BUCKETS', () => {
  it('sets order to match the supplied array index', () => {
    const next = reducer(state, { type: 'REORDER_BUCKETS', payload: ['b2', 'b1'] });
    expect(next.buckets.b2.order).toBe(0);
    expect(next.buckets.b1.order).toBe(1);
  });

  it('ignores ids that do not exist in state', () => {
    const next = reducer(state, { type: 'REORDER_BUCKETS', payload: ['b1', 'b_missing'] });
    expect(next.buckets.b1.order).toBe(0);
    expect(next.buckets.b_missing).toBeUndefined();
  });
});

// ── Tasks ──────────────────────────────────────────────────────────────────

describe('CREATE_TASK', () => {
  it('adds the task', () => {
    const t = { id: 't4', planId: 'p1', bucketId: 'b1', title: 'Task 4', order: 2 };
    const next = reducer(state, { type: 'CREATE_TASK', payload: t });
    expect(next.tasks.t4).toEqual(t);
  });
});

describe('UPDATE_TASK', () => {
  it('merges new fields', () => {
    const next = reducer(state, { type: 'UPDATE_TASK', payload: { id: 't1', title: 'Updated' } });
    expect(next.tasks.t1.title).toBe('Updated');
    expect(next.tasks.t1.bucketId).toBe('b1');
  });

  it('refreshes updatedAt', () => {
    const before = Date.now();
    const next = reducer(state, { type: 'UPDATE_TASK', payload: { id: 't1', title: 'Updated' } });
    const after = Date.now();
    const ts = new Date(next.tasks.t1.updatedAt).getTime();
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
  });
});

describe('DELETE_TASK', () => {
  it('removes only the targeted task', () => {
    const next = reducer(state, { type: 'DELETE_TASK', payload: 't1' });
    expect(next.tasks.t1).toBeUndefined();
    expect(next.tasks.t2).toBeDefined();
  });
});

describe('REORDER_TASKS', () => {
  it('updates order and bucketId for each entry', () => {
    const next = reducer(state, {
      type: 'REORDER_TASKS',
      payload: [
        { id: 't1', order: 5, bucketId: 'b2' },
        { id: 't2', order: 6, bucketId: 'b2' },
      ],
    });
    expect(next.tasks.t1.order).toBe(5);
    expect(next.tasks.t1.bucketId).toBe('b2');
    expect(next.tasks.t2.order).toBe(6);
    expect(next.tasks.t2.bucketId).toBe('b2');
    expect(next.tasks.t3.bucketId).toBe('b2'); // unchanged
  });

  it('refreshes updatedAt on reordered tasks', () => {
    const before = Date.now();
    const next = reducer(state, { type: 'REORDER_TASKS', payload: [{ id: 't1', order: 0, bucketId: 'b1' }] });
    const ts = new Date(next.tasks.t1.updatedAt).getTime();
    expect(ts).toBeGreaterThanOrEqual(before);
  });
});

// ── Members ────────────────────────────────────────────────────────────────

describe('CREATE_MEMBER', () => {
  it('adds the member', () => {
    const m = { id: 'm2', name: 'Bob' };
    const next = reducer(state, { type: 'CREATE_MEMBER', payload: m });
    expect(next.members.m2).toEqual(m);
  });
});

describe('UPDATE_MEMBER', () => {
  it('merges new fields', () => {
    const next = reducer(state, { type: 'UPDATE_MEMBER', payload: { id: 'm1', name: 'Alicia' } });
    expect(next.members.m1.name).toBe('Alicia');
  });
});

describe('DELETE_MEMBER', () => {
  it('removes the member', () => {
    const next = reducer(state, { type: 'DELETE_MEMBER', payload: 'm1' });
    expect(next.members.m1).toBeUndefined();
  });

  it('cascades — drops the member from every task assignee list', () => {
    const next = reducer(state, { type: 'DELETE_MEMBER', payload: 'm1' });
    expect(next.tasks.t1.assigneeIds).toEqual([]);
    expect(next.tasks.t3.assigneeIds).toEqual([]);
  });

  it('keeps co-assignees when one member is deleted', () => {
    const s = { ...state, tasks: { ...state.tasks, t1: { ...state.tasks.t1, assigneeIds: ['m1', 'm2'] } } };
    const next = reducer(s, { type: 'DELETE_MEMBER', payload: 'm1' });
    expect(next.tasks.t1.assigneeIds).toEqual(['m2']);
  });

  it('leaves tasks the member was not on untouched (same reference)', () => {
    const next = reducer(state, { type: 'DELETE_MEMBER', payload: 'm1' });
    expect(next.tasks.t2.assigneeIds).toEqual([]);
    expect(next.tasks.t2).toBe(state.tasks.t2);
  });
});

// ── Labels ─────────────────────────────────────────────────────────────────

describe('CREATE_LABEL', () => {
  it('adds the label', () => {
    const l = { id: 'l3', name: 'DevOps', color: '#red' };
    const next = reducer(state, { type: 'CREATE_LABEL', payload: l });
    expect(next.labels.l3).toEqual(l);
  });
});

describe('UPDATE_LABEL', () => {
  it('merges new fields', () => {
    const next = reducer(state, { type: 'UPDATE_LABEL', payload: { id: 'l1', name: 'FE' } });
    expect(next.labels.l1.name).toBe('FE');
    expect(next.labels.l1.color).toBe('#blue');
  });
});

describe('DELETE_LABEL', () => {
  it('removes the label', () => {
    const next = reducer(state, { type: 'DELETE_LABEL', payload: 'l1' });
    expect(next.labels.l1).toBeUndefined();
  });

  it('cascades — strips the label id from all task labelIds', () => {
    const next = reducer(state, { type: 'DELETE_LABEL', payload: 'l1' });
    expect(next.tasks.t1.labelIds).not.toContain('l1');
    expect(next.tasks.t3.labelIds).not.toContain('l1');
  });

  it('preserves other labels on tasks', () => {
    const next = reducer(state, { type: 'DELETE_LABEL', payload: 'l1' });
    expect(next.tasks.t3.labelIds).toContain('l2');
  });

  it('handles tasks with no labelIds gracefully', () => {
    const next = reducer(state, { type: 'DELETE_LABEL', payload: 'l1' });
    expect(next.tasks.t2.labelIds).toEqual([]);
  });
});

// ── UPDATE_* guard: non-existent id is a true no-op ───────────────────────

describe('UPDATE_* guards (non-existent id returns same state reference)', () => {
  it('UPDATE_PLAN with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UPDATE_PLAN', payload: { id: 'no-such-plan', name: 'Ghost' } });
    expect(result).toBe(state);
    expect(result.plans['no-such-plan']).toBeUndefined();
  });

  it('UPDATE_BUCKET with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UPDATE_BUCKET', payload: { id: 'no-such-bucket', name: 'Ghost' } });
    expect(result).toBe(state);
    expect(result.buckets['no-such-bucket']).toBeUndefined();
  });

  it('UPDATE_TASK with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UPDATE_TASK', payload: { id: 'no-such-task', title: 'Ghost' } });
    expect(result).toBe(state);
    expect(result.tasks['no-such-task']).toBeUndefined();
  });

  it('UPDATE_MEMBER with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UPDATE_MEMBER', payload: { id: 'no-such-member', name: 'Ghost' } });
    expect(result).toBe(state);
    expect(result.members['no-such-member']).toBeUndefined();
  });

  it('UPDATE_LABEL with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UPDATE_LABEL', payload: { id: 'no-such-label', name: 'Ghost' } });
    expect(result).toBe(state);
    expect(result.labels['no-such-label']).toBeUndefined();
  });
});

// ── Archive (Phase 2.1) ───────────────────────────────────────────────────

describe('ARCHIVE_TASK / UNARCHIVE_TASK', () => {
  it('ARCHIVE_TASK sets archived true on the task', () => {
    const next = reducer(state, { type: 'ARCHIVE_TASK', payload: 't1' });
    expect(next.tasks.t1.archived).toBe(true);
  });

  it('ARCHIVE_TASK leaves other tasks untouched', () => {
    const next = reducer(state, { type: 'ARCHIVE_TASK', payload: 't1' });
    expect(next.tasks.t2.archived).toBeFalsy();
    expect(next.tasks.t3.archived).toBeFalsy();
  });

  it('ARCHIVE_TASK with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'ARCHIVE_TASK', payload: 'no-such-task' });
    expect(result).toBe(state);
  });

  it('UNARCHIVE_TASK clears archived', () => {
    const archived = reducer(state, { type: 'ARCHIVE_TASK', payload: 't1' });
    const next = reducer(archived, { type: 'UNARCHIVE_TASK', payload: 't1' });
    expect(next.tasks.t1.archived).toBe(false);
  });

  it('UNARCHIVE_TASK with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UNARCHIVE_TASK', payload: 'no-such-task' });
    expect(result).toBe(state);
  });
});

describe('ARCHIVE_PLAN / UNARCHIVE_PLAN', () => {
  it('ARCHIVE_PLAN sets archived true on the plan', () => {
    const next = reducer(state, { type: 'ARCHIVE_PLAN', payload: 'p1' });
    expect(next.plans.p1.archived).toBe(true);
  });

  it('ARCHIVE_PLAN leaves the plan\'s buckets and tasks in state (no cascade delete)', () => {
    const next = reducer(state, { type: 'ARCHIVE_PLAN', payload: 'p1' });
    expect(next.buckets.b1).toBeDefined();
    expect(next.buckets.b2).toBeDefined();
    expect(next.tasks.t1).toBeDefined();
    expect(next.tasks.t2).toBeDefined();
    expect(next.tasks.t3).toBeDefined();
  });

  it('ARCHIVE_PLAN moves currentPlanId to the next active plan when archiving the current one', () => {
    // state.currentPlanId === 'p1'
    const next = reducer(state, { type: 'ARCHIVE_PLAN', payload: 'p1' });
    expect(next.currentPlanId).toBe('p2');
  });

  it('ARCHIVE_PLAN keeps currentPlanId when archiving a non-current plan', () => {
    const next = reducer(state, { type: 'ARCHIVE_PLAN', payload: 'p2' });
    expect(next.currentPlanId).toBe('p1');
  });

  it('ARCHIVE_PLAN sets currentPlanId null when no active plans remain', () => {
    const s1 = reducer(state, { type: 'ARCHIVE_PLAN', payload: 'p2' });
    const s2 = reducer(s1, { type: 'ARCHIVE_PLAN', payload: 'p1' });
    expect(s2.currentPlanId).toBeNull();
  });

  it('ARCHIVE_PLAN with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'ARCHIVE_PLAN', payload: 'no-such-plan' });
    expect(result).toBe(state);
  });

  it('UNARCHIVE_PLAN clears archived', () => {
    const archived = reducer(state, { type: 'ARCHIVE_PLAN', payload: 'p1' });
    const next = reducer(archived, { type: 'UNARCHIVE_PLAN', payload: 'p1' });
    expect(next.plans.p1.archived).toBe(false);
  });

  it('UNARCHIVE_PLAN with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UNARCHIVE_PLAN', payload: 'no-such-plan' });
    expect(result).toBe(state);
  });
});

// ── computePlanStats: checklist aggregates (Phase 2.2) ────────────────────

describe('computePlanStats — checklist-aware progress', () => {
  const mkTask = (over) => ({
    id: 'x', planId: 'p1', bucketId: 'b1', title: 't',
    completed: false, dueDate: null, checklist: [], archived: false, ...over,
  });

  it('sums checklist totals and done across tasks, with rounded pct', () => {
    const tasks = [
      mkTask({ checklist: [{ id: 'a', completed: true }, { id: 'b', completed: false }] }),
      mkTask({ checklist: [{ id: 'c', completed: true }, { id: 'd', completed: true }, { id: 'e', completed: false }] }),
    ];
    const s = computePlanStats(tasks);
    expect(s.checklistTotal).toBe(5);
    expect(s.checklistDone).toBe(3);
    expect(s.checklistPct).toBe(60);
  });

  it('tasks with empty or absent checklists contribute zero', () => {
    const s = computePlanStats([mkTask({ checklist: [] }), mkTask({ checklist: undefined })]);
    expect(s.checklistTotal).toBe(0);
    expect(s.checklistDone).toBe(0);
    expect(s.checklistPct).toBe(0);
  });

  it('archived tasks do not contribute to checklist totals', () => {
    const tasks = [
      mkTask({ checklist: [{ id: 'a', completed: true }] }),
      mkTask({ archived: true, checklist: [{ id: 'b', completed: true }, { id: 'c', completed: true }] }),
    ];
    const s = computePlanStats(tasks);
    expect(s.checklistTotal).toBe(1);
    expect(s.checklistDone).toBe(1);
  });

  it('preserves existing whole-task fields (total/completed/inProgress/pct)', () => {
    const s = computePlanStats([mkTask({ completed: true }), mkTask({ completed: false })]);
    expect(s.total).toBe(2);
    expect(s.completed).toBe(1);
    expect(s.inProgress).toBe(1);
    expect(s.pct).toBe(50);
  });

  it('excludes archived tasks from whole-task counts', () => {
    const s = computePlanStats([mkTask({ completed: true }), mkTask({ archived: true, completed: false })]);
    expect(s.total).toBe(1);
    expect(s.completed).toBe(1);
    expect(s.pct).toBe(100);
  });

  it('counts only incomplete overdue tasks', () => {
    const tasks = [mkTask({ dueDate: '2000-01-01' }), mkTask({ completed: true, dueDate: '2000-01-01' })];
    expect(computePlanStats(tasks).overdue).toBe(1);
  });

  it('returns zeroed stats for an empty task list', () => {
    const s = computePlanStats([]);
    expect(s).toEqual({ total: 0, completed: 0, overdue: 0, dueToday: 0, inProgress: 0, pct: 0, checklistTotal: 0, checklistDone: 0, checklistPct: 0 });
  });

  // Overdue/dueToday pivot on the LOCAL calendar day. Anchoring these to fixed
  // dates relative to "now" guards the timezone fix (local format, not UTC).
  describe('overdue / dueToday pivot on the local today', () => {
    const iso = (d) => format(d, 'yyyy-MM-dd');
    const today = iso(new Date());
    const yesterday = iso(addDays(new Date(), -1));
    const tomorrow = iso(addDays(new Date(), 1));

    it('counts a task due today in dueToday, not overdue', () => {
      const s = computePlanStats([mkTask({ dueDate: today })]);
      expect(s.dueToday).toBe(1);
      expect(s.overdue).toBe(0);
    });

    it('counts a task due yesterday as overdue, not dueToday', () => {
      const s = computePlanStats([mkTask({ dueDate: yesterday })]);
      expect(s.overdue).toBe(1);
      expect(s.dueToday).toBe(0);
    });

    it('a task due tomorrow is neither overdue nor dueToday', () => {
      const s = computePlanStats([mkTask({ dueDate: tomorrow })]);
      expect(s.overdue).toBe(0);
      expect(s.dueToday).toBe(0);
    });

    it('a completed task due today is not counted in dueToday', () => {
      const s = computePlanStats([mkTask({ dueDate: today, completed: true })]);
      expect(s.dueToday).toBe(0);
    });

    it('a task with no due date contributes to neither', () => {
      const s = computePlanStats([mkTask({ dueDate: null })]);
      expect(s.overdue).toBe(0);
      expect(s.dueToday).toBe(0);
    });
  });
});

// ── COMPLETE_RECURRING_TASK (Phase 2.4) ───────────────────────────────────

describe('COMPLETE_RECURRING_TASK', () => {
  const recurringState = (recurrence, extra = {}) => ({
    ...makeState(),
    tasks: {
      r1: {
        id: 'r1', planId: 'p1', bucketId: 'b1', title: 'Recur', completed: false, recurrence,
        checklist: [{ id: 'c1', text: 'step', completed: true }],
        startDate: null, dueDate: '2026-06-10', order: 0, labelIds: [], assigneeIds: [],
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...extra,
      },
    },
  });

  it('weekly: completing creates a new occurrence 7 days later', () => {
    const next = reducer(recurringState('weekly'), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r1.completed).toBe(true);
    expect(next.tasks.r2).toBeDefined();
    expect(next.tasks.r2.completed).toBe(false);
    expect(next.tasks.r2.dueDate).toBe('2026-06-17');
  });

  it('daily: advances dueDate by 1 day', () => {
    const next = reducer(recurringState('daily'), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2.dueDate).toBe('2026-06-11');
  });

  it('monthly: advances by 1 month with end-of-month rollover (Jan 31 -> Feb 28)', () => {
    const next = reducer(recurringState('monthly', { dueDate: '2026-01-31' }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2.dueDate).toBe('2026-02-28');
  });

  it('monthly: the anchor day returns after a short month (Feb 28 -> Mar 31, not Mar 28)', () => {
    const s1 = reducer(recurringState('monthly', { dueDate: '2026-01-31' }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(s1.tasks.r2.dueDate).toBe('2026-02-28');
    expect(s1.tasks.r2.recurrenceAnchor).toEqual({ start: null, due: 31 });
    const s2 = reducer(s1, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r2', nextId: 'r3' } });
    expect(s2.tasks.r3.dueDate).toBe('2026-03-31');   // anchor restored, no drift
  });

  it('resets all checklist items to not-done on the new occurrence, original unchanged', () => {
    const next = reducer(recurringState('weekly'), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2.checklist.every(c => c.completed === false)).toBe(true);
    expect(next.tasks.r1.checklist[0].completed).toBe(true);
  });

  it('advances startDate when present', () => {
    const next = reducer(recurringState('weekly', { startDate: '2026-06-01' }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2.startDate).toBe('2026-06-08');
  });

  it('leaves next dueDate null when the task has no dueDate', () => {
    const next = reducer(recurringState('weekly', { dueDate: null }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2).toBeDefined();
    expect(next.tasks.r2.dueDate).toBeNull();
  });

  it('does nothing when the task is already completed (no duplicate occurrence)', () => {
    const s = recurringState('weekly', { completed: true });
    const result = reducer(s, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(result).toBe(s);
  });

  it('returns same state reference for a missing task id', () => {
    const s = recurringState('weekly');
    const result = reducer(s, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'nope', nextId: 'r2' } });
    expect(result).toBe(s);
  });

  it('non-recurring task: marks complete without generating an occurrence', () => {
    const next = reducer(recurringState(null), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r1.completed).toBe(true);
    expect(next.tasks.r2).toBeUndefined();
  });

  it("end 'after': completing decrements remaining on the next occurrence", () => {
    const next = reducer(recurringState('weekly', { recurrenceEnd: { type: 'after', remaining: 3 } }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2).toBeDefined();
    expect(next.tasks.r2.recurrenceEnd).toEqual({ type: 'after', remaining: 2 });
  });

  it("end 'after': the final occurrence (remaining 1) generates nothing", () => {
    const next = reducer(recurringState('weekly', { recurrenceEnd: { type: 'after', remaining: 1 } }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r1.completed).toBe(true);
    expect(next.tasks.r2).toBeUndefined();
  });

  it("end 'on': generates while the next due date is within the end date", () => {
    const next = reducer(recurringState('weekly', { recurrenceEnd: { type: 'on', date: '2026-06-30' } }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2).toBeDefined();
    expect(next.tasks.r2.dueDate).toBe('2026-06-17');
  });

  it("end 'on': stops once the next due date passes the end date", () => {
    const next = reducer(recurringState('weekly', { recurrenceEnd: { type: 'on', date: '2026-06-15' } }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2).toBeUndefined();
  });

  it('is a single undoable step (one history entry; UNDO reverses completion and removes the occurrence)', () => {
    const hr = undoable(reducer);
    const fs = { past: [], present: recurringState('weekly'), future: [] };
    const after = hr(fs, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(after.past).toHaveLength(1);
    expect(after.present.tasks.r1.completed).toBe(true);
    expect(after.present.tasks.r2).toBeDefined();

    const undone = hr(after, { type: 'UNDO' });
    expect(undone.present.tasks.r1.completed).toBe(false);
    expect(undone.present.tasks.r2).toBeUndefined();
  });
});

// ── IMPORT_PLAN (Phase 2.5) ───────────────────────────────────────────────

describe('IMPORT_PLAN', () => {
  const transformed = {
    plan: { id: 'np', name: 'Imported', color: '#abc' },
    buckets: [{ id: 'nb', planId: 'np', name: 'Col', order: 0 }],
    tasks: [{ id: 'nt', planId: 'np', bucketId: 'nb', title: 'X', assigneeIds: ['nm'], labelIds: ['nl'] }],
    members: [{ id: 'nm', name: 'New Member' }],
    labels: [{ id: 'nl', name: 'New Label', color: '#111' }],
  };

  it('merges the imported plan without touching existing plans/buckets/tasks', () => {
    const next = reducer(state, { type: 'IMPORT_PLAN', payload: transformed });
    expect(next.plans.p1).toBeDefined();
    expect(next.plans.p2).toBeDefined();
    expect(next.buckets.b1).toBeDefined();
    expect(next.tasks.t1).toBeDefined();
    expect(next.plans.np).toEqual(transformed.plan);
    expect(next.buckets.nb).toBeDefined();
    expect(next.tasks.nt).toBeDefined();
    expect(next.members.nm).toBeDefined();
    expect(next.labels.nl).toBeDefined();
  });

  it('sets currentPlanId to the imported plan and view to board', () => {
    const next = reducer(state, { type: 'IMPORT_PLAN', payload: transformed });
    expect(next.currentPlanId).toBe('np');
    expect(next.currentView).toBe('board');
  });

  it('is a single undoable step (UNDO removes the plan and its merged members/labels)', () => {
    const hr = undoable(reducer);
    const fs = { past: [], present: state, future: [] };
    const after = hr(fs, { type: 'IMPORT_PLAN', payload: transformed });
    expect(after.past).toHaveLength(1);
    expect(after.present.plans.np).toBeDefined();
    expect(after.present.members.nm).toBeDefined();

    const undone = hr(after, { type: 'UNDO' });
    expect(undone.present.plans.np).toBeUndefined();
    expect(undone.present.members.nm).toBeUndefined();
    expect(undone.present.labels.nl).toBeUndefined();
  });
});

// ── Priorities (custom priority CRUD) ─────────────────────────────────────

describe('CREATE/UPDATE/DELETE/REORDER priority', () => {
  it('CREATE_PRIORITY adds a priority', () => {
    const p = { id: 'crit', name: 'Critical', color: '#000', order: 2 };
    const next = reducer(state, { type: 'CREATE_PRIORITY', payload: p });
    expect(next.priorities.crit).toEqual(p);
  });

  it('UPDATE_PRIORITY merges fields', () => {
    const next = reducer(state, { type: 'UPDATE_PRIORITY', payload: { id: 'medium', name: 'Normal', color: '#0f0' } });
    expect(next.priorities.medium.name).toBe('Normal');
    expect(next.priorities.medium.color).toBe('#0f0');
    expect(next.priorities.medium.order).toBe(0);
  });

  it('UPDATE_PRIORITY with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'UPDATE_PRIORITY', payload: { id: 'nope', name: 'X' } });
    expect(result).toBe(state);
  });

  it('DELETE_PRIORITY removes it and reassigns its tasks to the first remaining', () => {
    // t1 and t3 use 'medium'; delete 'medium' → reassign to first remaining ('high')
    const next = reducer(state, { type: 'DELETE_PRIORITY', payload: 'medium' });
    expect(next.priorities.medium).toBeUndefined();
    expect(next.tasks.t1.priority).toBe('high');
    expect(next.tasks.t3.priority).toBe('high');
    expect(next.tasks.t2.priority).toBe('high'); // already 'high', unchanged
  });

  it('DELETE_PRIORITY with unknown id returns same state reference', () => {
    const result = reducer(state, { type: 'DELETE_PRIORITY', payload: 'nope' });
    expect(result).toBe(state);
  });

  it('DELETE_PRIORITY refuses to delete the last remaining priority', () => {
    const single = { ...makeState(), priorities: { only: { id: 'only', name: 'Only', color: '#111', order: 0 } } };
    const result = reducer(single, { type: 'DELETE_PRIORITY', payload: 'only' });
    expect(result).toBe(single);
  });

  it('REORDER_PRIORITIES sets order to match the supplied array', () => {
    const next = reducer(state, { type: 'REORDER_PRIORITIES', payload: ['high', 'medium'] });
    expect(next.priorities.high.order).toBe(0);
    expect(next.priorities.medium.order).toBe(1);
  });
});

// ── Bulk task actions ─────────────────────────────────────────────────────

describe('BULK_UPDATE_TASKS / BULK_DELETE_TASKS', () => {
  it('BULK_UPDATE_TASKS applies fields to all listed existing tasks', () => {
    const next = reducer(state, { type: 'BULK_UPDATE_TASKS', payload: { ids: ['t1', 't2'], fields: { completed: true } } });
    expect(next.tasks.t1.completed).toBe(true);
    expect(next.tasks.t2.completed).toBe(true);
    expect(next.tasks.t3.completed).toBe(false);
  });

  it('BULK_UPDATE_TASKS can move tasks to another bucket', () => {
    const next = reducer(state, { type: 'BULK_UPDATE_TASKS', payload: { ids: ['t1'], fields: { bucketId: 'b2' } } });
    expect(next.tasks.t1.bucketId).toBe('b2');
  });

  it('BULK_UPDATE_TASKS returns same state reference when nothing matches', () => {
    const result = reducer(state, { type: 'BULK_UPDATE_TASKS', payload: { ids: ['nope'], fields: { completed: true } } });
    expect(result).toBe(state);
  });

  it('BULK_DELETE_TASKS removes all listed tasks, leaving others', () => {
    const next = reducer(state, { type: 'BULK_DELETE_TASKS', payload: { ids: ['t1', 't3'] } });
    expect(next.tasks.t1).toBeUndefined();
    expect(next.tasks.t3).toBeUndefined();
    expect(next.tasks.t2).toBeDefined();
  });

  it('BULK_DELETE_TASKS returns same state reference when nothing matches', () => {
    const result = reducer(state, { type: 'BULK_DELETE_TASKS', payload: { ids: ['nope'] } });
    expect(result).toBe(state);
  });

  it('bulk actions are a single undoable step', () => {
    const hr = undoable(reducer);
    const after = hr({ past: [], present: state, future: [] }, { type: 'BULK_DELETE_TASKS', payload: { ids: ['t1', 't2'] } });
    expect(after.past).toHaveLength(1);
    expect(after.present.tasks.t1).toBeUndefined();
    const undone = hr(after, { type: 'UNDO' });
    expect(undone.present.tasks.t1).toBeDefined();
    expect(undone.present.tasks.t2).toBeDefined();
  });
});

// ── Review fixes: migration, ghost filters, recurrence end, bulk complete ──

// A corrupted backup is often the user's only copy, so the contract is:
// migrate() never throws, and whatever survives is safe for the UI to consume.
describe('normalizeState — corrupted backups are repaired, not rejected', () => {
  const bare = () => ({ plans: {}, buckets: {}, tasks: {}, members: {}, labels: {}, priorities: {}, filters: {}, currentView: 'board' });

  describe('never throws on junk input', () => {
    const junk = [
      ['null', null],
      ['undefined', undefined],
      ['a string', 'nope'],
      ['a number', 42],
      ['an array', []],
      ['null slices', { plans: null, tasks: null, filters: null, priorities: null }],
      ['array where a map belongs', { plans: [], tasks: [] }],
      ['a record that is an array', { plans: { p1: [] } }],
      ['null records', { plans: { p1: null }, tasks: { t1: null } }],
    ];
    for (const [label, input] of junk) {
      it(`survives ${label}`, () => {
        expect(() => normalizeState(input)).not.toThrow();
        const out = normalizeState(input);
        for (const k of ['plans', 'buckets', 'tasks', 'members', 'labels', 'priorities', 'filters']) {
          expect(out[k], k).toBeTypeOf('object');
          expect(out[k], k).not.toBeNull();
        }
      });
    }

    it('migrate() returns null instead of throwing on a malformed wrapper', () => {
      for (const w of [null, undefined, 'x', 42, {}, { version: 4 }, { version: 4, state: null }, { state: {} }]) {
        expect(() => migrate(w)).not.toThrow();
        expect(migrate(w)).toBeNull();
      }
    });
  });

  it('rebuilds filters so the board can read them without guards', () => {
    const out = normalizeState({ ...bare(), filters: { labelIds: null, priorities: 'x', assigneeIds: undefined, completionStatus: 'bogus', search: 5 } });
    expect(out.filters.labelIds).toEqual([]);
    expect(out.filters.priorities).toEqual([]);
    expect(out.filters.assigneeIds).toEqual([]);
    expect(out.filters.completionStatus).toBe('all');
    expect(out.filters.search).toBe('');
  });

  it('keeps null in assigneeIds — it is the Unassigned filter, not junk', () => {
    const s = { ...bare(), members: { m1: { id: 'm1', name: 'Alex' } }, filters: { assigneeIds: [null, 'm1', 7] } };
    expect(normalizeState(s).filters.assigneeIds).toEqual([null, 'm1']);
  });

  it('recovers a missing id from the map key rather than dropping the record', () => {
    const out = normalizeState({ ...bare(), tasks: { t1: { title: 'No id' } } });
    expect(out.tasks.t1).toBeDefined();
    expect(out.tasks.t1.id).toBe('t1');
  });

  it('rewrites an id that disagrees with its key so the record stays addressable', () => {
    // Otherwise it renders via Object.values() but no reducer case can find it.
    const out = normalizeState({ ...bare(), tasks: { t1: { id: 'WRONG', title: 'Mismatched' } } });
    expect(out.tasks.t1.id).toBe('t1');
  });

  it('repairs malformed checklist and note entries, not just the arrays', () => {
    const out = normalizeState({ ...bare(), tasks: { t1: { id: 't1', title: 'T', checklist: [null, { text: 'a' }, 'junk'], notesList: [{ text: 'n' }] } } });
    expect(out.tasks.t1.checklist).toHaveLength(1);
    expect(out.tasks.t1.checklist[0]).toMatchObject({ text: 'a', completed: false });
    expect(typeof out.tasks.t1.checklist[0].id).toBe('string');
    expect(out.tasks.t1.notesList[0].authorName).toBe('Unknown');
  });

  it('drops non-string ids out of labelIds/assigneeIds', () => {
    const out = normalizeState({
      ...bare(),
      labels: { l1: { id: 'l1', name: 'Frontend', color: '#fff' } },
      members: { m1: { id: 'm1', name: 'Alex' } },
      tasks: { t1: { id: 't1', title: 'T', labelIds: ['l1', null, 3], assigneeIds: [undefined, 'm1'] } },
    });
    expect(out.tasks.t1.labelIds).toEqual(['l1']);
    expect(out.tasks.t1.assigneeIds).toEqual(['m1']);
  });

  it('substitutes the defaults when priorities would be empty', () => {
    // Every task stores a priority id and the pickers render from this slice.
    const out = normalizeState({ ...bare(), priorities: {} });
    expect(Object.keys(out.priorities).length).toBeGreaterThan(0);
    expect(out.priorities.medium).toBeDefined();
  });

  it('fills the string fields the UI dereferences', () => {
    const out = normalizeState({ ...bare(), plans: { p1: { id: 'p1' } }, tasks: { t1: { id: 't1' } } });
    expect(typeof out.plans.p1.createdAt).toBe('string');   // sidebar sorts on this
    expect(typeof out.plans.p1.name).toBe('string');
    expect(typeof out.tasks.t1.title).toBe('string');       // search reads this
  });

  it('leaves already-complete state untouched', () => {
    // "Complete" now means the full canonical shape with every reference
    // resolvable — anything less and normalization legitimately fills it in.
    const good = {
      ...bare(),
      plans: { p1: { id: 'p1', name: 'Plan', color: '#fff', archived: false, createdAt: '2026-01-01T00:00:00.000Z' } },
      buckets: { b1: { id: 'b1', planId: 'p1', name: 'Backlog', color: '#94a3b8', order: 0 } },
      labels: { l1: { id: 'l1', name: 'Frontend', color: '#3b82f6' } },
      members: { m1: { id: 'm1', name: 'Alex', color: '#6366f1' } },
      tasks: { t1: {
        id: 't1', planId: 'p1', bucketId: 'b1', title: 'Task', description: '',
        priority: 'medium', startDate: null, dueDate: '2026-03-01',
        labelIds: ['l1'], assigneeIds: ['m1'],
        checklist: [{ id: 'c1', text: 'step', completed: true }], notesList: [],
        recurrence: null, recurrenceEnd: null, recurrenceAnchor: null, recurrenceProcessed: false, meeting: null,
        completed: false, archived: false, order: 0,
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
      } },
      priorities: { medium: { id: 'medium', name: 'Medium', color: '#3b82f6', order: 0 } },
      currentPlanId: 'p1',
    };
    const out = normalizeState(good);
    expect(out.plans).toEqual(good.plans);
    expect(out.buckets).toEqual(good.buckets);
    expect(out.tasks).toEqual(good.tasks);
    expect(out.priorities).toEqual(good.priorities);
  });
});

describe('migrate()', () => {
  it('upgrades a v1 wrapper by adding the priorities slice', () => {
    const v1 = { version: 1, state: { ...makeState() } };
    delete v1.state.priorities;
    const out = migrate(v1);
    expect(out).not.toBeNull();
    expect(out.priorities).toBeDefined();
    expect(Object.keys(out.priorities)).toContain('medium');
  });

  it('returns null for an unknown newer version', () => {
    expect(migrate({ version: 99, state: makeState() })).toBeNull();
  });

  describe('v3 → v4 (single assignee becomes a list)', () => {
    const v3State = () => ({
      ...makeState(),
      tasks: {
        t1: { id: 't1', title: 'Assigned', assigneeId: 'm1', meeting: null },
        t2: { id: 't2', title: 'Unassigned', assigneeId: null, meeting: null },
      },
    });

    it('preserves the existing person as a one-element list', () => {
      const out = migrate({ version: 3, state: v3State() });
      expect(out.tasks.t1.assigneeIds).toEqual(['m1']);
    });

    it('turns an unassigned task into an empty list, never [null]', () => {
      const out = migrate({ version: 3, state: v3State() });
      expect(out.tasks.t2.assigneeIds).toEqual([]);
    });

    it('drops the legacy key so the shape matches makeTask', () => {
      const out = migrate({ version: 3, state: v3State() });
      expect(out.tasks.t1).not.toHaveProperty('assigneeId');
      expect(out.tasks.t2).not.toHaveProperty('assigneeId');
    });

    // A backup written before priorities existed must still land on v4.
    it('walks the whole v1 → v2 → v3 → v4 chain', () => {
      const v1 = { version: 1, state: { ...v3State() } };
      delete v1.state.priorities;
      const out = migrate(v1);
      expect(out).not.toBeNull();
      expect(out.priorities).toBeDefined();          // v1 → v2
      expect(out.tasks.t1.meeting).toBeNull();       // v2 → v3
      expect(out.tasks.t1.assigneeIds).toEqual(['m1']); // v3 → v4
    });
  });

  it('upgrades a v2 wrapper by defaulting meeting on every task', () => {
    const s = makeState();
    for (const t of Object.values(s.tasks)) delete t.meeting;
    const out = migrate({ version: 2, state: s });
    expect(out).not.toBeNull();
    for (const t of Object.values(out.tasks)) expect(t.meeting).toBeNull();
  });

  it('preserves an existing meeting through the v2 upgrade', () => {
    const s = makeState();
    const [firstId] = Object.keys(s.tasks);
    s.tasks[firstId].meeting = { id: 'mtg1', subject: 'Kickoff', start: '2026-03-01T14:00' };
    const out = migrate({ version: 2, state: s });
    expect(out.tasks[firstId].meeting).toMatchObject({ id: 'mtg1', subject: 'Kickoff', start: '2026-03-01T14:00' });
  });

  it('keeps a meeting missing its start, with a null date rather than an invented one', () => {
    const s = makeState();
    const [firstId] = Object.keys(s.tasks);
    s.tasks[firstId].meeting = { id: 'mtg1', subject: 'Kickoff' };
    const m = migrate({ version: 2, state: s }).tasks[firstId].meeting;
    expect(m).not.toBeNull();
    expect(m.subject).toBe('Kickoff');   // what the user typed survives
    expect(m.start).toBeNull();          // what they never chose is not fabricated
  });

  // The chain must still carry the oldest backups all the way forward.
  it('chains v1 all the way to v3 (priorities AND meeting)', () => {
    const s = makeState();
    delete s.priorities;
    for (const t of Object.values(s.tasks)) delete t.meeting;
    const out = migrate({ version: 1, state: s });
    expect(out).not.toBeNull();
    expect(Object.keys(out.priorities)).toContain('medium');
    for (const t of Object.values(out.tasks)) expect(t.meeting).toBeNull();
  });

  it('handles a state with no tasks at all', () => {
    const out = migrate({ version: 2, state: { ...makeState(), tasks: {} } });
    expect(out.tasks).toEqual({});
  });
});

describe('task meetings', () => {
  const meeting = {
    id: 'mtg1', provider: 'teams', subject: 'Design review',
    start: '2026-08-12T14:00', durationMinutes: 30,
    joinUrl: null, attendeeIds: ['m1'],
  };

  it('UPDATE_TASK attaches a meeting to the task', () => {
    const next = reducer(makeState(), { type: 'UPDATE_TASK', payload: { id: 't1', meeting } });
    expect(next.tasks.t1.meeting).toEqual(meeting);
  });

  it('UPDATE_TASK clears a meeting with null', () => {
    const withMeeting = reducer(makeState(), { type: 'UPDATE_TASK', payload: { id: 't1', meeting } });
    const cleared = reducer(withMeeting, { type: 'UPDATE_TASK', payload: { id: 't1', meeting: null } });
    expect(cleared.tasks.t1.meeting).toBeNull();
  });

  it('attaching a meeting leaves other tasks untouched', () => {
    const state = makeState();
    const next = reducer(state, { type: 'UPDATE_TASK', payload: { id: 't1', meeting } });
    expect(next.tasks.t2).toBe(state.tasks.t2);
  });

  // A generated occurrence must not inherit a join link for a call that
  // already happened — same reasoning as resetting the checklist.
  it('a recurring task does NOT carry its meeting to the next occurrence', () => {
    const base = makeState();
    base.tasks.t1 = {
      ...base.tasks.t1,
      recurrence: 'weekly', dueDate: '2026-06-10', startDate: null,
      recurrenceEnd: null, meeting,
    };
    const next = reducer(base, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 't1', nextId: 't1b' } });
    expect(next.tasks.t1.meeting).toEqual(meeting);   // the completed one keeps it
    expect(next.tasks.t1b.meeting).toBeNull();        // the new one starts clean
    expect(next.tasks.t1b.dueDate).toBe('2026-06-17');
  });
});

describe('DELETE_* strips deleted ids from active filters', () => {
  it('DELETE_MEMBER removes the id from filters.assigneeIds', () => {
    const s = { ...makeState(), filters: { ...makeState().filters, assigneeIds: ['m1'] } };
    const next = reducer(s, { type: 'DELETE_MEMBER', payload: 'm1' });
    expect(next.filters.assigneeIds).toEqual([]);
  });

  it('DELETE_LABEL removes the id from filters.labelIds', () => {
    const s = { ...makeState(), filters: { ...makeState().filters, labelIds: ['l1'] } };
    const next = reducer(s, { type: 'DELETE_LABEL', payload: 'l1' });
    expect(next.filters.labelIds).toEqual([]);
  });

  it('DELETE_PRIORITY removes the id from filters.priorities', () => {
    const s = { ...makeState(), filters: { ...makeState().filters, priorities: ['high'] } };
    const next = reducer(s, { type: 'DELETE_PRIORITY', payload: 'high' });
    expect(next.filters.priorities).toEqual([]);
  });
});

describe('DELETE_* missing-id guards (same-reference no-op)', () => {
  for (const type of ['DELETE_PLAN', 'DELETE_BUCKET', 'DELETE_TASK', 'DELETE_MEMBER', 'DELETE_LABEL']) {
    it(type + ' with unknown id returns the same state reference', () => {
      const result = reducer(state, { type, payload: 'nope' });
      expect(result).toBe(state);
    });
  }

  it('DELETE_PLAN keeps currentPlanId when deleting a NON-current plan', () => {
    // state.currentPlanId === 'p1'; delete p2
    const next = reducer(state, { type: 'DELETE_PLAN', payload: 'p2' });
    expect(next.currentPlanId).toBe('p1');
  });
});

describe("recurrence end 'on' without a due date (was: infinite series)", () => {
  const mk = (extra) => ({
    ...makeState(),
    tasks: {
      r1: {
        id: 'r1', planId: 'p1', bucketId: 'b1', title: 'R', completed: false,
        recurrence: 'daily', startDate: '2026-07-04', dueDate: null,
        recurrenceEnd: { type: 'on', date: '2026-07-05' },
        checklist: [], labelIds: [], assigneeIds: [], order: 0,
        updatedAt: '2026-01-01T00:00:00.000Z', ...extra,
      },
    },
  });

  it('advances via startDate while within the end date', () => {
    const next = reducer(mk({}), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2).toBeDefined();          // 07-05 <= end 07-05
    expect(next.tasks.r2.startDate).toBe('2026-07-05');
  });

  it('stops once the next start date passes the end date', () => {
    const next = reducer(mk({ startDate: '2026-07-05' }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r1.completed).toBe(true);
    expect(next.tasks.r2).toBeUndefined();        // next would be 07-06 > end
  });

  it('a dateless series with an "on" end stops instead of recurring forever', () => {
    const next = reducer(mk({ startDate: null }), { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'r1', nextId: 'r2' } });
    expect(next.tasks.r2).toBeUndefined();
  });
});

describe('BULK_COMPLETE_TASKS', () => {
  const withRecurring = () => ({
    ...makeState(),
    tasks: {
      ...makeState().tasks,
      r1: {
        id: 'r1', planId: 'p1', bucketId: 'b1', title: 'Recur', completed: false,
        recurrence: 'weekly', dueDate: '2026-06-10', startDate: null, recurrenceEnd: null,
        checklist: [{ id: 'c1', text: 's', completed: true }], labelIds: [], assigneeIds: [],
        order: 5, updatedAt: '2026-01-01T00:00:00.000Z',
      },
    },
  });

  it('completes plain tasks and spawns the next occurrence for recurring ones', () => {
    const next = reducer(withRecurring(), {
      type: 'BULK_COMPLETE_TASKS',
      payload: { entries: [{ id: 't1', nextId: 'x1' }, { id: 'r1', nextId: 'x2' }] },
    });
    expect(next.tasks.t1.completed).toBe(true);
    expect(next.tasks.x1).toBeUndefined();        // non-recurring: no occurrence
    expect(next.tasks.r1.completed).toBe(true);
    expect(next.tasks.x2).toBeDefined();          // recurring: next occurrence
    expect(next.tasks.x2.dueDate).toBe('2026-06-17');
    expect(next.tasks.x2.checklist[0].completed).toBe(false);
  });

  it('skips already-completed and missing ids; all-noop returns same reference', () => {
    const s = withRecurring();
    const completedState = { ...s, tasks: { ...s.tasks, t1: { ...s.tasks.t1, completed: true }, t2: { ...s.tasks.t2, completed: true }, t3: { ...s.tasks.t3, completed: true }, r1: { ...s.tasks.r1, completed: true } } };
    const result = reducer(completedState, {
      type: 'BULK_COMPLETE_TASKS',
      payload: { entries: [{ id: 't1', nextId: 'x1' }, { id: 'ghost', nextId: 'x2' }] },
    });
    expect(result).toBe(completedState);
  });

  it('is a single undoable step', () => {
    const hr = undoable(reducer);
    const fsLocal = { past: [], present: withRecurring(), future: [] };
    const after = hr(fsLocal, { type: 'BULK_COMPLETE_TASKS', payload: { entries: [{ id: 't1', nextId: 'x1' }, { id: 'r1', nextId: 'x2' }] } });
    expect(after.past).toHaveLength(1);
    const undone = hr(after, { type: 'UNDO' });
    expect(undone.present.tasks.t1.completed).toBe(false);
    expect(undone.present.tasks.x2).toBeUndefined();
  });
});

describe('UNDO/REDO restore content, not navigation', () => {
  it('UNDO keeps the current plan/view/theme while reverting content', () => {
    const hr = undoable(reducer);
    let s = { past: [], present: makeState(), future: [] };
    s = hr(s, { type: 'CREATE_TASK', payload: { id: 'nt', planId: 'p1', bucketId: 'b1', title: 'N', order: 9 } });
    s = hr(s, { type: 'SET_CURRENT_PLAN', payload: 'p2' });   // excluded from history
    s = hr(s, { type: 'TOGGLE_DARK' });                        // excluded from history
    const undone = hr(s, { type: 'UNDO' });
    expect(undone.present.tasks.nt).toBeUndefined();           // content reverted
    expect(undone.present.currentPlanId).toBe('p2');           // navigation kept
    expect(undone.present.darkMode).toBe(true);                // theme kept
  });

  it('falls back to an existing plan when the kept currentPlanId is absent from the restored content', () => {
    const hr = undoable(reducer);
    let s = { past: [], present: makeState(), future: [] };
    // CREATE_PLAN switches to the new plan AND is a content edit.
    s = hr(s, { type: 'CREATE_PLAN', payload: { id: 'p3', name: 'New', color: '#333', createdAt: '2026-01-01T00:00:00.000Z' } });
    const undone = hr(s, { type: 'UNDO' });
    // p3 no longer exists in the restored content; we must not point at it.
    expect(undone.present.plans.p3).toBeUndefined();
    expect(undone.present.currentPlanId).not.toBe('p3');
    expect(undone.present.plans[undone.present.currentPlanId]).toBeDefined();
  });
});
