import { describe, it, expect } from 'vitest';
import { bucketByDue } from './dueGroups';

// The order bucketByDue returns its groups in. Previously a DUE_GROUP_ORDER
// export, but nothing in the app read it — MyTasksView lays the sections out
// explicitly — so it lived only to be asserted here.
const GROUP_KEYS = ['overdue', 'today', 'thisWeek', 'later', 'noDate'];

// Fixed reference: June 14, 2026 (local midnight).
const REF = new Date(2026, 5, 14);

const t = (id, dueDate) => ({ id, dueDate });

describe('bucketByDue', () => {
  it('places a task due yesterday in overdue', () => {
    const g = bucketByDue([t('a', '2026-06-13')], REF);
    expect(g.overdue.map(x => x.id)).toEqual(['a']);
  });

  it('places a task due today in today', () => {
    const g = bucketByDue([t('a', '2026-06-14')], REF);
    expect(g.today.map(x => x.id)).toEqual(['a']);
  });

  it('places a task due in 3 days in thisWeek', () => {
    const g = bucketByDue([t('a', '2026-06-17')], REF);
    expect(g.thisWeek.map(x => x.id)).toEqual(['a']);
  });

  it('includes the 7th day in thisWeek (inclusive boundary)', () => {
    const g = bucketByDue([t('a', '2026-06-21')], REF);
    expect(g.thisWeek.map(x => x.id)).toEqual(['a']);
  });

  it('places the 8th day in later (exclusive boundary)', () => {
    const g = bucketByDue([t('a', '2026-06-22')], REF);
    expect(g.later.map(x => x.id)).toEqual(['a']);
  });

  it('places a task due in 10 days in later', () => {
    const g = bucketByDue([t('a', '2026-06-24')], REF);
    expect(g.later.map(x => x.id)).toEqual(['a']);
  });

  it('places a task with null dueDate in noDate', () => {
    const g = bucketByDue([t('a', null)], REF);
    expect(g.noDate.map(x => x.id)).toEqual(['a']);
  });

  it('places a task with absent dueDate in noDate', () => {
    const g = bucketByDue([{ id: 'a' }], REF);
    expect(g.noDate.map(x => x.id)).toEqual(['a']);
  });

  it('sorts dated groups ascending by dueDate', () => {
    const g = bucketByDue([t('late', '2026-06-20'), t('early', '2026-06-16')], REF);
    expect(g.thisWeek.map(x => x.id)).toEqual(['early', 'late']);
  });

  it('distributes a mixed set into the correct groups', () => {
    const tasks = [
      t('o', '2026-06-01'),
      t('td', '2026-06-14'),
      t('tw', '2026-06-18'),
      t('l', '2026-07-01'),
      t('n', null),
    ];
    const g = bucketByDue(tasks, REF);
    expect(g.overdue.map(x => x.id)).toEqual(['o']);
    expect(g.today.map(x => x.id)).toEqual(['td']);
    expect(g.thisWeek.map(x => x.id)).toEqual(['tw']);
    expect(g.later.map(x => x.id)).toEqual(['l']);
    expect(g.noDate.map(x => x.id)).toEqual(['n']);
  });

  it('returns all five groups as arrays even when empty', () => {
    const g = bucketByDue([], REF);
    for (const key of GROUP_KEYS) {
      expect(Array.isArray(g[key])).toBe(true);
      expect(g[key]).toHaveLength(0);
    }
  });
});
