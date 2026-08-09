import { describe, it, expect } from 'vitest';
import { generateId, getInitials, clamp, defaultPriorityId, makeTask, checklistProgress } from './helpers';

describe('generateId', () => {
  it('generates unique lowercase alphanumeric ids', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateId()));
    expect(ids.size).toBe(200);
    ids.forEach(id => expect(id).toMatch(/^[a-z0-9]+$/));
  });
});

describe('getInitials', () => {
  it('takes the first letter of the first two words', () => expect(getInitials('Alex Chen')).toBe('AC'));
  it('single word gives one initial', () => expect(getInitials('Alex')).toBe('A'));
  it('caps at two initials for long names', () => expect(getInitials('Jean Claude Van Damme')).toBe('JC'));
  it('falls back to ? for empty', () => expect(getInitials('')).toBe('?'));
});

describe('clamp', () => {
  it('clamps below', () => expect(clamp(-5, 0, 10)).toBe(0));
  it('clamps above', () => expect(clamp(15, 0, 10)).toBe(10));
  it('passes through in range', () => expect(clamp(5, 0, 10)).toBe(5));
});

describe('defaultPriorityId', () => {
  it('returns the priority with the lowest order', () => {
    expect(defaultPriorityId({
      a: { id: 'a', order: 2 },
      b: { id: 'b', order: 0 },
      c: { id: 'c', order: 1 },
    })).toBe('b');
  });
  it('falls back to medium for an empty/missing slice', () => {
    expect(defaultPriorityId({})).toBe('medium');
    expect(defaultPriorityId(undefined)).toBe('medium');
  });
});

describe('makeTask', () => {
  it('produces the full canonical task shape (no schema drift)', () => {
    const t = makeTask({ id: 'x', planId: 'p', bucketId: 'b', title: 'T', priority: 'medium', order: 3 });
    // The canonical field list from CLAUDE.md — a creation site missing any of
    // these caused real drift bugs before the factory existed.
    expect(Object.keys(t).sort()).toEqual([
      'archived', 'assigneeIds', 'bucketId', 'checklist', 'completed', 'createdAt',
      'description', 'dueDate', 'id', 'labelIds', 'meeting', 'notesList', 'order', 'planId',
      'priority', 'recurrence', 'recurrenceEnd', 'startDate', 'title', 'updatedAt',
    ].sort());
    expect(t.completed).toBe(false);
    expect(t.archived).toBe(false);
    expect(t.checklist).toEqual([]);
    expect(t.notesList).toEqual([]);
    expect(t.recurrence).toBeNull();
    expect(t.meeting).toBeNull();
    expect(t.order).toBe(3);
  });
});

describe('checklistProgress', () => {
  it('counts done and total', () => {
    const t = { checklist: [{ completed: true }, { completed: false }, { completed: true }] };
    expect(checklistProgress(t)).toEqual({ done: 2, total: 3 });
  });
  it('handles a missing checklist', () => {
    expect(checklistProgress({})).toEqual({ done: 0, total: 0 });
  });
});
