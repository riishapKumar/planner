import { describe, it, expect, beforeEach } from 'vitest';
import { reducer, undoable } from './PlannerContext';

// The wrapped reducer under test
const hr = undoable(reducer);

// ── Minimal known state ────────────────────────────────────────────────────

function makePresent() {
  return {
    plans:   { p1: { id: 'p1', name: 'Plan 1', color: '#111' } },
    buckets: { b1: { id: 'b1', planId: 'p1', name: 'Bucket 1', order: 0 } },
    tasks: {
      t1: { id: 't1', planId: 'p1', bucketId: 'b1', title: 'Task 1', assigneeId: null, labelIds: [], order: 0, completed: false, updatedAt: '2026-01-01T00:00:00.000Z' },
      t2: { id: 't2', planId: 'p1', bucketId: 'b1', title: 'Task 2', assigneeId: null, labelIds: [], order: 1, completed: false, updatedAt: '2026-01-01T00:00:00.000Z' },
    },
    members: {},
    labels:  {},
    filters: { search: '', priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all' },
    currentView:       'board',
    currentPlanId:     'p1',
    darkMode:          false,
    sidebarCollapsed:  false,
  };
}

function makeFullState() {
  return { past: [], present: makePresent(), future: [] };
}

// A simple content action that adds a new task
function addTask(id, title = 'New Task') {
  return {
    type: 'CREATE_TASK',
    payload: {
      id, planId: 'p1', bucketId: 'b1', title, description: '',
      priority: 'medium', startDate: null, dueDate: null,
      assigneeId: null, labelIds: [], checklist: [], notes: '',
      completed: false, order: 99,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    },
  };
}

let fs;
beforeEach(() => { fs = makeFullState(); });

// ── A. UNDO / REDO basics ──────────────────────────────────────────────────

describe('A. UNDO / REDO basics', () => {
  it('content action pushes present→past, updates present, clears future', () => {
    const withFuture = { ...fs, future: [makePresent()] };
    const s1 = hr(withFuture, addTask('tx'));
    expect(s1.past).toHaveLength(1);
    expect(s1.past[0]).toBe(withFuture.present);
    expect(s1.present.tasks.tx).toBeDefined();
    expect(s1.future).toHaveLength(0);
  });

  it('UNDO restores the previous present and moves current present to future', () => {
    const s1 = hr(fs, addTask('tx'));
    const s2 = hr(s1, { type: 'UNDO' });
    expect(s2.present).toEqual(fs.present);
    expect(s2.future).toHaveLength(1);
    expect(s2.future[0]).toEqual(s1.present);
    expect(s2.past).toHaveLength(0);
  });

  it('REDO reverses UNDO', () => {
    const s1 = hr(fs, addTask('tx'));
    const s2 = hr(s1, { type: 'UNDO' });
    const s3 = hr(s2, { type: 'REDO' });
    expect(s3.present).toEqual(s1.present);
    expect(s3.past).toHaveLength(1);
    expect(s3.future).toHaveLength(0);
  });

  it('UNDO with empty past is a no-op (returns same reference)', () => {
    const result = hr(fs, { type: 'UNDO' });
    expect(result).toBe(fs);
  });

  it('REDO with empty future is a no-op (returns same reference)', () => {
    const result = hr(fs, { type: 'REDO' });
    expect(result).toBe(fs);
  });

  it('a new content action after UNDO clears future (cannot redo across a new edit)', () => {
    const s1 = hr(fs, addTask('t3'));
    const s2 = hr(s1, { type: 'UNDO' });
    expect(s2.future).toHaveLength(1);
    const s3 = hr(s2, addTask('t4'));    // new edit wipes future
    expect(s3.future).toHaveLength(0);
    expect(s3.past).toHaveLength(1);
    expect(s3.present.tasks.t4).toBeDefined();
    expect(s3.present.tasks.t3).toBeUndefined();
  });
});

// ── B. History cap at 50 ──────────────────────────────────────────────────

describe('B. History cap at 50', () => {
  function apply60Edits(initial) {
    let s = initial;
    for (let i = 0; i < 60; i++) {
      s = hr(s, { type: 'UPDATE_TASK', payload: { id: 't1', title: `Edit ${i}` } });
    }
    return s;
  }

  it('past is capped at exactly 50 after 60 content actions', () => {
    const s = apply60Edits(fs);
    expect(s.past).toHaveLength(50);
  });

  it('present has the most recent value ("Edit 59")', () => {
    const s = apply60Edits(fs);
    expect(s.present.tasks.t1.title).toBe('Edit 59');
  });

  it('undoing 50 times succeeds and the 51st UNDO is a no-op', () => {
    let s = apply60Edits(fs);
    for (let i = 0; i < 50; i++) {
      s = hr(s, { type: 'UNDO' });
    }
    expect(s.past).toHaveLength(0);
    const afterExtra = hr(s, { type: 'UNDO' });
    expect(afterExtra).toBe(s);   // same reference — true no-op
  });

  it('kept the most recent 50 — oldest dropped: bottom of history is "Edit 9"', () => {
    // After 60 edits: oldest entry in past was the state before "Edit 10" was applied,
    // meaning past[0].tasks.t1.title === "Edit 9" (the 10th edit, 0-indexed).
    // After 50 undos we land on that oldest preserved entry.
    let s = apply60Edits(fs);
    for (let i = 0; i < 50; i++) {
      s = hr(s, { type: 'UNDO' });
    }
    expect(s.present.tasks.t1.title).toBe('Edit 9');
  });
});

// ── C. Excluded actions do not create history entries ──────────────────────

describe('C. Excluded actions do not create history entries', () => {
  // Build a state with one real content edit in the past so we can verify
  // that excluded actions neither grow nor shrink the history.
  function stateWithHistory() {
    return hr(fs, addTask('tx'));
  }

  const excludedActions = [
    ['SET_VIEW',         { type: 'SET_VIEW',         payload: 'gantt' }],
    ['SET_FILTER',       { type: 'SET_FILTER',        payload: { search: 'hello' } }],
    ['CLEAR_FILTERS',    { type: 'CLEAR_FILTERS' }],
    ['SET_CURRENT_PLAN', { type: 'SET_CURRENT_PLAN',  payload: 'p1' }],
    ['TOGGLE_DARK',      { type: 'TOGGLE_DARK' }],
    ['TOGGLE_SIDEBAR',   { type: 'TOGGLE_SIDEBAR' }],
  ];

  for (const [name, action] of excludedActions) {
    it(`${name} updates present but leaves past array reference unchanged`, () => {
      const s1 = stateWithHistory();
      const s2 = hr(s1, action);
      expect(s2.past).toBe(s1.past);       // same reference — not cloned, not grown
      expect(s2.present).not.toBe(s1.present); // present DID change
    });

    it(`${name}: UNDO after the excluded action undoes the last real content edit but keeps current UI state`, () => {
      const s1 = stateWithHistory();
      const s2 = hr(s1, action);
      const s3 = hr(s2, { type: 'UNDO' });
      // Content (the task added by the real edit) is reverted…
      expect(s3.present.tasks).toEqual(fs.present.tasks);
      expect(s3.past).toHaveLength(0);
      // …but UI slices keep their CURRENT values — undo restores content, not
      // navigation, so undoing after a view/theme change doesn't teleport the
      // user back to snapshot-era UI state.
      for (const k of ['currentPlanId', 'currentView', 'filters', 'darkMode', 'sidebarCollapsed']) {
        expect(s3.present[k]).toEqual(s2.present[k]);
      }
    });
  }

  it('excluded action also leaves the future array reference unchanged', () => {
    const s1 = hr(fs, addTask('tx'));
    const s2 = hr(s1, { type: 'UNDO' });        // s2 now has a non-empty future
    const futureBefore = s2.future;
    const s3 = hr(s2, { type: 'TOGGLE_DARK' });
    expect(s3.future).toBe(futureBefore);         // future reference preserved
  });
});

// ── D. No-op actions do not pollute history ───────────────────────────────

describe('D. No-op actions do not grow past', () => {
  it('unknown action type returns the same fullState reference (true no-op)', () => {
    const result = hr(fs, { type: 'THIS_ACTION_TYPE_DOES_NOT_EXIST' });
    expect(result).toBe(fs);
  });

  it('unknown action on a state with history also returns same reference', () => {
    const s1 = hr(fs, addTask('tx'));
    const result = hr(s1, { type: 'ANOTHER_UNKNOWN_ACTION' });
    expect(result).toBe(s1);
  });
});

// ── E. IMPORT_STATE ────────────────────────────────────────────────────────

describe('E. IMPORT_STATE (base reducer)', () => {
  const importPayload = {
    plans:   { ip1: { id: 'ip1', name: 'Imported Plan', color: '#999' } },
    buckets: { ib1: { id: 'ib1', planId: 'ip1', name: 'Imported Bucket', order: 0 } },
    tasks:   { it1: { id: 'it1', planId: 'ip1', bucketId: 'ib1', title: 'Imported Task', labelIds: [], order: 0 } },
    members: {},
    labels:  {},
    // These should be IGNORED (state keeps its own values):
    darkMode:         true,
    sidebarCollapsed: true,
    filters:          { search: 'IGNORE ME', priorities: ['high'], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'completed' },
    currentView:      'gantt',
    currentPlanId:    'IGNORE ME',
  };

  function importFrom(preState) {
    return reducer(preState, { type: 'IMPORT_STATE', payload: importPayload });
  }

  it('replaces plans with imported plans', () => {
    const next = importFrom(makePresent());
    expect(next.plans).toEqual(importPayload.plans);
    expect(next.plans.p1).toBeUndefined();        // original plan gone
  });

  it('replaces buckets, tasks, members, labels with imported ones', () => {
    const next = importFrom(makePresent());
    expect(next.buckets).toEqual(importPayload.buckets);
    expect(next.tasks).toEqual(importPayload.tasks);
    expect(next.members).toEqual(importPayload.members);
    expect(next.labels).toEqual(importPayload.labels);
  });

  it('currentPlanId becomes the first imported plan id', () => {
    const next = importFrom(makePresent());
    expect(next.currentPlanId).toBe('ip1');
  });

  it('currentPlanId is null when the import has zero plans', () => {
    const next = reducer(makePresent(), { type: 'IMPORT_STATE', payload: { ...importPayload, plans: {} } });
    expect(next.currentPlanId).toBeNull();
  });

  it('preserves darkMode from pre-import state (ignores payload value)', () => {
    // importPayload has darkMode: true, but pre-state has darkMode: false
    const next = importFrom({ ...makePresent(), darkMode: false });
    expect(next.darkMode).toBe(false);
  });

  it('preserves darkMode when pre-state is dark', () => {
    const next = importFrom({ ...makePresent(), darkMode: true });
    expect(next.darkMode).toBe(true);
  });

  it('preserves sidebarCollapsed from pre-import state', () => {
    const next = importFrom({ ...makePresent(), sidebarCollapsed: true });
    expect(next.sidebarCollapsed).toBe(true);
  });

  it('resets filters to empty regardless of payload filters', () => {
    const next = importFrom(makePresent());
    expect(next.filters.search).toBe('');
    expect(next.filters.priorities).toEqual([]);
    expect(next.filters.completionStatus).toBe('all');
  });

  it('sets currentView to board regardless of payload currentView', () => {
    const next = importFrom(makePresent());
    expect(next.currentView).toBe('board');
  });
});

describe('E. IMPORT_STATE is undoable', () => {
  const importPayload = {
    plans:   { ip1: { id: 'ip1', name: 'Imported Plan', color: '#999' } },
    buckets: {},
    tasks:   {},
    members: {},
    labels:  {},
  };

  it('IMPORT_STATE creates a past entry and UNDO restores pre-import state', () => {
    const s1 = hr(fs, { type: 'IMPORT_STATE', payload: importPayload });
    expect(s1.past).toHaveLength(1);
    expect(s1.present.plans.ip1).toBeDefined();
    expect(s1.present.plans.p1).toBeUndefined();

    const s2 = hr(s1, { type: 'UNDO' });
    expect(s2.present).toEqual(fs.present);
    expect(s2.past).toHaveLength(0);
    expect(s2.future).toHaveLength(1);
  });

  it('REDO after undoing an import re-applies the import', () => {
    const s1 = hr(fs, { type: 'IMPORT_STATE', payload: importPayload });
    const s2 = hr(s1, { type: 'UNDO' });
    const s3 = hr(s2, { type: 'REDO' });
    expect(s3.present.plans.ip1).toBeDefined();
    expect(s3.present.plans.p1).toBeUndefined();
  });
});
