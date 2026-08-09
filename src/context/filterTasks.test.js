import { describe, it, expect } from 'vitest';
import { filterTasks } from './PlannerContext';

const EMPTY = {
  search: '', priorities: [], assigneeIds: [], labelIds: [],
  dueDateStart: null, dueDateEnd: null, completionStatus: 'all',
};

const tasks = [
  { id: 'a', title: 'Fix login bug', description: 'OAuth flow', priority: 'urgent', assigneeIds: ['m1'], labelIds: ['l1'], dueDate: '2026-07-01', completed: false },
  { id: 'b', title: 'Design homepage', description: '', priority: 'low', assigneeIds: [], labelIds: ['l2'], dueDate: '2026-07-10', completed: false },
  { id: 'c', title: 'Write docs', description: 'covers the login flow too', priority: 'medium', assigneeIds: ['m2'], labelIds: [], dueDate: null, completed: true },
];

const ids = (result) => result.map(t => t.id);
const run = (overrides) => filterTasks(tasks, { ...EMPTY, ...overrides });

describe('filterTasks', () => {
  it('returns everything with empty filters', () => {
    expect(ids(run({}))).toEqual(['a', 'b', 'c']);
  });

  describe('search', () => {
    it('matches title case-insensitively', () => expect(ids(run({ search: 'LOGIN' }))).toEqual(['a', 'c']));
    it('matches description text', () => expect(ids(run({ search: 'oauth' }))).toEqual(['a']));
    it('no match returns empty', () => expect(ids(run({ search: 'zzz' }))).toEqual([]));
  });

  describe('priorities', () => {
    it('matches any of the selected priorities', () => {
      expect(ids(run({ priorities: ['urgent', 'low'] }))).toEqual(['a', 'b']);
    });
  });

  describe('assignees', () => {
    it('matches selected member ids', () => expect(ids(run({ assigneeIds: ['m2'] }))).toEqual(['c']));
    it('null in the list matches unassigned tasks (Unassigned preset)', () => {
      expect(ids(run({ assigneeIds: [null] }))).toEqual(['b']);
    });

    // Multi-assignee: a task belongs to everyone on it, so filtering by any one
    // of them must surface it.
    it('matches a task if ANY of its assignees is selected', () => {
      const multi = [{ id: 'x', title: 'Shared', description: '', priority: 'low', assigneeIds: ['m1', 'm2'], labelIds: [], dueDate: null, completed: false }];
      expect(ids(filterTasks(multi, { ...EMPTY, assigneeIds: ['m2'] }))).toEqual(['x']);
      expect(ids(filterTasks(multi, { ...EMPTY, assigneeIds: ['m1'] }))).toEqual(['x']);
    });

    it('does not match when none of the task\'s assignees is selected', () => {
      const multi = [{ id: 'x', title: 'Shared', description: '', priority: 'low', assigneeIds: ['m1', 'm2'], labelIds: [], dueDate: null, completed: false }];
      expect(ids(filterTasks(multi, { ...EMPTY, assigneeIds: ['m9'] }))).toEqual([]);
    });

    it('a co-assigned task is not "unassigned"', () => {
      const multi = [{ id: 'x', title: 'Shared', description: '', priority: 'low', assigneeIds: ['m1'], labelIds: [], dueDate: null, completed: false }];
      expect(ids(filterTasks(multi, { ...EMPTY, assigneeIds: [null] }))).toEqual([]);
    });

    it('combines a person and the unassigned bucket in one filter', () => {
      expect(ids(run({ assigneeIds: ['m1', null] })).sort()).toEqual(['a', 'b']);
    });
  });

  describe('labels', () => {
    it('matches tasks carrying ANY selected label', () => {
      expect(ids(run({ labelIds: ['l1', 'l2'] }))).toEqual(['a', 'b']);
    });
    it('tasks without labels never match a label filter', () => {
      expect(ids(run({ labelIds: ['l1'] }))).not.toContain('c');
    });
  });

  describe('due date range', () => {
    it('excludes tasks with NO due date when a range is set (keeps Overdue preset accurate)', () => {
      expect(ids(run({ dueDateEnd: '2026-12-31' }))).toEqual(['a', 'b']);
    });
    it('start bound is inclusive', () => {
      expect(ids(run({ dueDateStart: '2026-07-10' }))).toEqual(['b']);
    });
    it('end bound is inclusive', () => {
      expect(ids(run({ dueDateEnd: '2026-07-01' }))).toEqual(['a']);
    });
    it('start and end combine into a window', () => {
      expect(ids(run({ dueDateStart: '2026-07-02', dueDateEnd: '2026-07-15' }))).toEqual(['b']);
    });
  });

  describe('completion status', () => {
    it("'completed' keeps only done tasks", () => expect(ids(run({ completionStatus: 'completed' }))).toEqual(['c']));
    it("'incomplete' keeps only open tasks", () => expect(ids(run({ completionStatus: 'incomplete' }))).toEqual(['a', 'b']));
  });

  it('filters combine with AND semantics', () => {
    expect(ids(run({ search: 'login', completionStatus: 'incomplete', priorities: ['urgent'] }))).toEqual(['a']);
  });
});
