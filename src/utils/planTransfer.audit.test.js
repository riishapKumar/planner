import { describe, it, expect } from 'vitest';
import { buildPlanBundle, validatePlanBundle, transformPlanBundle } from './planTransfer';
import { normalizeState } from '../context/normalize';
import { reducer } from '../context/PlannerContext';

const now = '2028-02-15T20:00:00.000Z';
const source = () => normalizeState({
  plans: { p1: { id: 'p1', name: 'Transfer audit', createdAt: now } },
  buckets: { b1: { id: 'b1', planId: 'p1', name: 'Tasks', order: 0 } },
  tasks: { t1: { id: 't1', planId: 'p1', bucketId: 'b1', title: 'Task with meeting', priority: 'custom', assigneeIds: ['m1'], meeting: { id: 'meeting-1', subject: 'Review', start: '2028-02-29T09:00', durationMinutes: 30, attendeeIds: ['m2'] } } },
  members: { m1: { id: 'm1', name: 'Assignee', email: 'assignee@example.test' }, m2: { id: 'm2', name: 'Meeting attendee', email: 'attendee@example.test' } },
  labels: {}, priorities: { custom: { id: 'custom', name: 'Release blocker', color: '#aa2277', order: 0 } },
  currentPlanId: 'p1', currentView: 'board', filters: {},
}, { now });
const bundle = () => ({ ...buildPlanBundle(source(), 'p1'), members: Object.values(source().members), priorities: Object.values(source().priorities) });
const generator = () => { let id = 0; return () => `copy-${++id}`; };

describe('per-plan data safety audit', () => {
  it('exports meeting-only attendees as well as task assignees', () => {
    expect(buildPlanBundle(source(), 'p1').members.map(member => member.id).sort()).toEqual(['m1', 'm2']);
  });

  it('exports custom priority metadata referenced by the plan', () => {
    expect(buildPlanBundle(source(), 'p1').priorities).toEqual([{ id: 'custom', name: 'Release blocker', color: '#aa2277', order: 0 }]);
  });

  it('rewires meeting attendees to independent imported member records', () => {
    const imported = transformPlanBundle(bundle(), generator());
    const attendee = imported.members.find(member => member.name === 'Meeting attendee');
    expect(imported.tasks[0].meeting.attendeeIds).toEqual([attendee.id]);
    expect(imported.tasks[0].meeting.attendeeIds).not.toContain('m2');
  });

  it('keeps imported custom priorities valid through a save/reload normalization', () => {
    const imported = transformPlanBundle(bundle(), generator());
    const target = normalizeState({ currentView: 'board', priorities: { existing: { id: 'existing', name: 'Existing', color: '#224466', order: 0 } } }, { now });
    const state = reducer(target, { type: 'IMPORT_PLAN', payload: imported });
    const task = state.tasks[imported.tasks[0].id];
    expect(state.priorities[task.priority]).toMatchObject({ name: 'Release blocker', color: '#aa2277' });
    expect(normalizeState(JSON.parse(JSON.stringify(state)), { now }).tasks[task.id].priority).toBe(task.priority);
  });

  it('normalizes accepted malformed task/member fields instead of throwing or rendering unsafe shapes', () => {
    const input = bundle();
    input.plan.createdAt = 42;
    input.tasks[0].assigneeIds = 'not-an-array';
    input.tasks[0].labelIds = 42;
    input.tasks[0].checklist = [null, { text: 12 }];
    input.tasks[0].notesList = [null, { text: 42 }];
    input.tasks[0].dueDate = '2028-02-31';
    input.members[0].email = 7;
    input.members[0].name = 9;
    expect(validatePlanBundle(input)).toBe(true);
    const imported = transformPlanBundle(input, generator());
    expect(Number.isNaN(Date.parse(imported.plan.createdAt))).toBe(false);
    expect(imported.tasks[0]).toMatchObject({ assigneeIds: [], labelIds: [], dueDate: null });
    expect(imported.tasks[0].checklist).toEqual([expect.objectContaining({ text: '', completed: false })]);
    expect(imported.members[0]).toMatchObject({ name: 'Unknown member', email: null });
  });

  it.each([NaN, Infinity, 1.5])('rejects unsupported non-integer bundle version %s', version => {
    expect(validatePlanBundle({ ...bundle(), version })).toBe(false);
  });

  it.each(['tasks', 'members', 'buckets', 'labels', 'priorities'])('rejects duplicate %s identities rather than silently replacing records', slice => {
    const input = bundle();
    if (!input[slice].length) input[slice] = [{ id: 'one', name: 'One' }];
    input[slice].push({ ...input[slice][0], title: 'Distinct record', name: 'Distinct record' });
    expect(validatePlanBundle(input)).toBe(false);
  });

  it('accepts legacy exports without priority metadata and resolves unknown keys immediately at the destination', () => {
    const input = bundle();
    delete input.priorities;
    input.tasks[0].priority = 'not-configured';
    const imported = transformPlanBundle(input, generator());
    const target = source();
    const after = reducer(target, { type: 'IMPORT_PLAN', payload: imported });
    expect(after.tasks[imported.tasks[0].id].priority).toBe('custom');
    expect(after.priorities.custom).toEqual(target.priorities.custom);
  });
});
