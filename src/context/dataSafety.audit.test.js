import { describe, it, expect } from 'vitest';
import { normalizeState } from './normalize';
import { reducer, undoable, migrate } from './PlannerContext';

const now = '2028-02-15T20:00:00.000Z';
const initial = () => normalizeState({
  plans: { p1: { id: 'p1', name: 'Audit plan' } },
  buckets: { b1: { id: 'b1', planId: 'p1', name: 'Audit bucket' } },
  tasks: { t1: { id: 't1', planId: 'p1', bucketId: 'b1', title: 'Audit task', priority: 'priority-1', assigneeIds: ['m1'], labelIds: ['l1'] } },
  members: { m1: { id: 'm1', name: 'Audit member' } },
  labels: { l1: { id: 'l1', name: 'Audit label' } },
  priorities: { 'priority-1': { id: 'priority-1', name: 'Audit priority', order: 0 } },
  currentPlanId: 'p1', currentView: 'board', filters: {},
}, { now });

describe('adversarial persisted identity recovery', () => {
  it.each(['plans', 'buckets', 'tasks', 'members', 'labels', 'priorities'])('preserves an own __proto__ identity in %s through normalization and JSON reload', slice => {
    const input = initial();
    const [oldId, record] = Object.entries(input[slice])[0];
    input[slice] = Object.fromEntries([['__proto__', { ...record, id: '__proto__' }]]);
    if (slice === 'plans') { input.buckets.b1.planId = '__proto__'; input.tasks.t1.planId = '__proto__'; input.currentPlanId = '__proto__'; }
    if (slice === 'buckets') input.tasks.t1.bucketId = '__proto__';
    if (slice === 'members') input.tasks.t1.assigneeIds = ['__proto__'];
    if (slice === 'labels') input.tasks.t1.labelIds = ['__proto__'];
    if (slice === 'priorities') input.tasks.t1.priority = '__proto__';
    const repaired = normalizeState(JSON.parse(JSON.stringify(input)), { now });
    expect(Object.hasOwn(repaired[slice], '__proto__')).toBe(true);
    expect(repaired[slice].__proto__.id).toBe('__proto__');
    expect(normalizeState(JSON.parse(JSON.stringify(repaired)), { now })).toEqual(repaired);
    expect(Object.hasOwn(repaired[slice], oldId)).toBe(false);
    expect({}.id).toBeUndefined();
  });

  it.each([1, 2, 3, 4])('preserves reserved identities through the complete v%s migration chain', version => {
    const input = initial();
    const plan = input.plans.p1;
    const bucket = input.buckets.b1;
    const task = input.tasks.t1;
    input.plans = Object.fromEntries([['__proto__', { ...plan, id: '__proto__' }]]);
    input.buckets = Object.fromEntries([['__proto__', { ...bucket, id: '__proto__', planId: '__proto__' }]]);
    input.tasks = Object.fromEntries([['__proto__', { ...task, id: '__proto__', planId: '__proto__', bucketId: '__proto__' }]]);
    input.currentPlanId = '__proto__';
    const migrated = migrate({ version, state: JSON.parse(JSON.stringify(input)) }, { now });
    expect(Object.hasOwn(migrated.tasks, '__proto__')).toBe(true);
    expect(migrated.tasks.__proto__.title).toBe('Audit task');
    expect(Object.hasOwn(migrated.plans, '__proto__')).toBe(true);
    expect(migrated.plans.__proto__.name).toBe('Audit plan');
    expect(migrated.tasks.__proto__.planId).toBe('__proto__');
  });
});

describe('history filter referential integrity', () => {
  it.each([
    ['CREATE_MEMBER', 'members', 'assigneeIds', { id: 'added', name: 'New member' }],
    ['CREATE_LABEL', 'labels', 'labelIds', { id: 'added', name: 'New label' }],
    ['CREATE_PRIORITY', 'priorities', 'priorities', { id: 'added', name: 'New priority', order: 1 }],
  ])('undoing %s drops a selected filter for the entity that no longer exists', (type, slice, filter, payload) => {
    const history = undoable(reducer);
    let state = { past: [], present: initial(), future: [] };
    state = history(state, { type, payload });
    state = history(state, { type: 'SET_FILTER', payload: { [filter]: ['added'] } });
    state = history(state, { type: 'UNDO' });
    expect(state.present[slice].added).toBeUndefined();
    expect(state.present.filters[filter]).toEqual([]);
  });
});
