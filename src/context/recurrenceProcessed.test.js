import { describe, it, expect } from 'vitest';
import { migrate, reducer, undoable, SCHEMA_VERSION } from './PlannerContext';
import { normalizeState } from './normalize';
import { buildPlanBundle, transformPlanBundle } from '../utils/planTransfer';
import { makeTask } from '../utils/helpers';

const NOW = '2028-02-15T20:00:00.000Z';
const task = (patch = {}) => ({ id: 'original', planId: 'plan', bucketId: 'bucket', title: 'Weekly review', recurrence: 'weekly', recurrenceEnd: null, startDate: null, dueDate: '2028-02-29', completed: false, ...patch });
function workspace(patch = {}) {
  return normalizeState({ plans: { plan: { id: 'plan', name: 'Plan' } }, buckets: { bucket: { id: 'bucket', name: 'Bucket', planId: 'plan' } }, tasks: { original: task(patch) }, currentPlanId: 'plan', currentView: 'board' }, { now: NOW });
}
const complete = (state, id = 'original', nextId = 'next') => reducer(state, { type: 'COMPLETE_RECURRING_TASK', payload: { id, nextId } });
const update = (state, patch) => reducer(state, { type: 'UPDATE_TASK', payload: { id: 'original', ...patch } });

describe('durable recurrence processing', () => {
  it('reclosing a manually reopened occurrence never generates a second successor', () => {
    const first = complete(workspace());
    const reopened = update(first, { completed: false });
    const reclosed = complete(reopened, 'original', 'duplicate-next');
    expect(Object.keys(reclosed.tasks).sort()).toEqual(['next', 'original']);
    expect(reclosed.tasks.original).toMatchObject({ completed: true, recurrenceProcessed: true });
    expect(reclosed.tasks.next.recurrenceProcessed).toBe(false);
  });

  it('consumes the recurrence decision even when its end condition creates no successor', () => {
    const first = complete(workspace({ recurrenceEnd: { type: 'after', remaining: 1 } }));
    const reopened = update(first, { completed: false, recurrenceEnd: null, recurrence: 'daily', dueDate: '2028-03-15' });
    const reclosed = complete(reopened);
    expect(Object.keys(reclosed.tasks)).toEqual(['original']);
    expect(reclosed.tasks.original.recurrenceProcessed).toBe(true);
  });

  it('does not overwrite an unrelated record when the requested successor ID collides', () => {
    const state = workspace();
    state.tasks.next = { ...state.tasks.original, id: 'next', title: 'Independent same-date task' };
    expect(complete(state)).toBe(state);
    expect(state.tasks.next.title).toBe('Independent same-date task');
  });

  it('undo reverses completion, the consumed marker and generated task as one action', () => {
    const history = undoable(reducer);
    const initial = { past: [], present: workspace(), future: [] };
    const completed = history(initial, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'original', nextId: 'next' } });
    const undone = history(completed, { type: 'UNDO' });
    expect(undone.present.tasks.original.recurrenceProcessed).toBe(false);
    expect(undone.present.tasks.next).toBeUndefined();
    expect(Object.keys(complete(undone.present).tasks).sort()).toEqual(['next', 'original']);
  });

  it.each(['edit', 'delete', 'archive'])('reclosing preserves an independently %s successor', operation => {
    let state = complete(workspace());
    if (operation === 'edit') state = reducer(state, { type: 'UPDATE_TASK', payload: { id: 'next', title: 'Edited successor', dueDate: '2028-04-12' } });
    if (operation === 'delete') state = reducer(state, { type: 'DELETE_TASK', payload: 'next' });
    if (operation === 'archive') state = reducer(state, { type: 'ARCHIVE_TASK', payload: 'next' });
    const successor = state.tasks.next;
    const reclosed = complete(update(state, { completed: false }), 'original', 'extra');
    expect(reclosed.tasks.next).toBe(successor);
    expect(reclosed.tasks.extra).toBeUndefined();
  });

  it('never clears processing when recurrence is disabled and enabled again', () => {
    let state = update(complete(workspace()), { completed: false, recurrence: null });
    state = update(state, { recurrence: 'monthly', recurrenceEnd: null });
    expect(Object.keys(complete(state, 'original', 'extra').tasks).sort()).toEqual(['next', 'original']);
  });

  it('lets an unprocessed generated successor advance independently', () => {
    const state = complete(complete(workspace()), 'next', 'third');
    expect(state.tasks.next).toMatchObject({ completed: true, recurrenceProcessed: true });
    expect(state.tasks.third).toMatchObject({ dueDate: '2028-03-14', completed: false, recurrenceProcessed: false });
  });

  it('does not infer duplicate occurrences from matching titles and dates', () => {
    const state = workspace();
    state.tasks.independent = { ...state.tasks.original, id: 'independent', dueDate: '2028-03-07' };
    const result = complete(state);
    expect(Object.keys(result.tasks).sort()).toEqual(['independent', 'next', 'original']);
    expect(result.tasks.independent).toBe(state.tasks.independent);
  });

  it.each([undefined, null, '', 'original'])('rejects invalid/colliding generation identity %s without consuming the occurrence', nextId => {
    const state = workspace();
    expect(reducer(state, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'original', nextId } })).toBe(state);
    expect(state.tasks.original.recurrenceProcessed).toBe(false);
  });

  it('does not require an unused successor ID when reclosing a processed occurrence', () => {
    const state = workspace({ recurrenceProcessed: true });
    const result = reducer(state, { type: 'COMPLETE_RECURRING_TASK', payload: { id: 'original' } });
    expect(result.tasks.original.completed).toBe(true);
    expect(Object.keys(result.tasks)).toEqual(['original']);
  });

  it('uses identical consumption semantics for bulk completion and preserves reserved generated IDs', () => {
    let state = workspace();
    state = reducer(state, { type: 'BULK_COMPLETE_TASKS', payload: { entries: [{ id: 'original', nextId: '__proto__' }] } });
    expect(Object.hasOwn(state.tasks, '__proto__')).toBe(true);
    expect(state.tasks.__proto__).toMatchObject({ id: '__proto__', completed: false, recurrenceProcessed: false });
    state = update(state, { completed: false });
    const result = reducer(state, { type: 'BULK_COMPLETE_TASKS', payload: { entries: [{ id: 'original', nextId: 'extra' }] } });
    expect(result.tasks.extra).toBeUndefined();
    expect(result.tasks.original.recurrenceProcessed).toBe(true);
  });

  it('bulk collision rejects only that completion and preserves unrelated records', () => {
    const state = workspace();
    state.tasks.other = { ...state.tasks.original, id: 'other', recurrence: null };
    const result = reducer(state, { type: 'BULK_COMPLETE_TASKS', payload: { entries: [{ id: 'original', nextId: 'other' }, { id: 'other' }] } });
    expect(result.tasks.original).toBe(state.tasks.original);
    expect(result.tasks.other.completed).toBe(true);
  });

  it('non-recurring completion does not consume future recurrence eligibility', () => {
    const first = complete(workspace({ recurrence: null }));
    expect(first.tasks.original.recurrenceProcessed).toBe(false);
    const result = complete(update(first, { completed: false, recurrence: 'weekly' }));
    expect(result.tasks.next).toBeDefined();
  });
});

describe('schema 6 recurrence migration', () => {
  it('conservatively consumes completed legacy recurring tasks without inferring any successor relationship', () => {
    const legacy = workspace({ completed: true });
    delete legacy.tasks.original.recurrenceProcessed;
    legacy.tasks.independent = { ...legacy.tasks.original, id: 'independent', completed: false };
    const migrated = migrate({ version: 5, state: legacy }, { now: NOW });
    expect(SCHEMA_VERSION).toBe(6);
    expect(migrated.tasks.original.recurrenceProcessed).toBe(true);
    expect(migrated.tasks.independent.recurrenceProcessed).toBe(false);
    expect(Object.keys(migrated.tasks).sort()).toEqual(['independent', 'original']);
  });

  it('preserves processed incomplete occurrences through a schema 6 backup round trip', () => {
    const state = workspace({ recurrenceProcessed: true });
    const imported = migrate(JSON.parse(JSON.stringify({ version: 6, state })), { now: NOW });
    expect(imported?.tasks.original.recurrenceProcessed).toBe(true);
    expect(Object.keys(complete(imported).tasks)).toEqual(['original']);
  });

  it.each([1, 2, 3, 4, 5])('migrates v%s completed recurring tasks without trusting a previously unknown false flag', version => {
    const state = workspace({ completed: true, recurrenceProcessed: false });
    expect(migrate({ version, state }, { now: NOW }).tasks.original.recurrenceProcessed).toBe(true);
  });

  it('cannot infer already reopened legacy originals and does not invent historical links', () => {
    const state = workspace({ completed: false, recurrenceProcessed: true });
    const migrated = migrate({ version: 5, state }, { now: NOW });
    expect(migrated.tasks.original.recurrenceProcessed).toBe(false);
    expect(Object.keys(migrated.tasks)).toEqual(['original']);
  });

  it.each([true, false])('preserves explicit v6 marker %s during normalization', recurrenceProcessed => {
    expect(workspace({ completed: true, recurrenceProcessed }).tasks.original.recurrenceProcessed).toBe(recurrenceProcessed);
  });

  it.each([undefined, null, 'false', 1])('repairs malformed/missing completed occurrence marker %s conservatively', recurrenceProcessed => {
    expect(workspace({ completed: true, recurrenceProcessed }).tasks.original.recurrenceProcessed).toBe(true);
    expect(workspace({ completed: false, recurrenceProcessed }).tasks.original.recurrenceProcessed).toBe(false);
  });

  it.each([null, 'broken', [1]])('migration tolerates malformed task records %s before normalization', value => {
    const state = workspace();
    state.tasks.original = value;
    expect(() => migrate({ version: 5, state }, { now: NOW })).not.toThrow();
  });

  it('the new-task factory always starts a fresh unprocessed occurrence', () => {
    expect(makeTask({ id: 'new', title: 'New' }).recurrenceProcessed).toBe(false);
  });

  it.each([5, 6])('plan import v%s carries the consumption contract into independent new identities', version => {
    const state = workspace({ completed: true, recurrenceProcessed: version === 6 });
    const bundle = { ...buildPlanBundle(state, 'plan'), version };
    let sequence = 0;
    const copy = transformPlanBundle(bundle, () => `copy-${++sequence}`);
    expect(copy.tasks).toHaveLength(1);
    expect(copy.tasks[0].id).not.toBe('original');
    expect(copy.tasks[0].recurrenceProcessed).toBe(true);
    expect(copy.tasks[0].completed).toBe(true);
  });
});
