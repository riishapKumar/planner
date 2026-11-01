import { describe, it, expect } from 'vitest';
import { stageTextDraft, mergeTextDrafts, recoveryDraftSnapshot, releasedDraftConflicts } from './taskDrafts';

const state = () => ({ tasks: { t1: { id: 't1', title: 'Original', description: 'Before', updatedAt: 'old' } }, plans: {} });
const now = '2028-02-15T20:00:00.000Z';

describe('text draft snapshots', () => {
  it('materializes canonical text fields without mutating committed state or adding a draft field', () => {
    const original = state();
    const drafts = new Map();
    stageTextDraft(drafts, original, 't1', 'title', 'Focused title', now);
    stageTextDraft(drafts, original, 't1', 'description', 'Focused description', now);
    const { snapshot, conflicts } = mergeTextDrafts(original, drafts.values());
    expect(snapshot.tasks.t1).toEqual({ id: 't1', title: 'Focused title', description: 'Focused description', updatedAt: now });
    expect(snapshot.plans).toBe(original.plans);
    expect(original.tasks.t1.title).toBe('Original');
    expect(conflicts).toEqual([]);
    expect(Object.keys(snapshot)).toEqual(Object.keys(original));
  });

  it('preserves newer canonical text and provides the old draft as a separate recoverable snapshot', () => {
    const original = state();
    const drafts = new Map();
    stageTextDraft(drafts, original, 't1', 'title', 'Old focused draft', now);
    const newer = { ...original, tasks: { t1: { ...original.tasks.t1, title: 'Newer owner text' } } };
    const { snapshot, conflicts } = mergeTextDrafts(newer, drafts.values());
    expect(snapshot).toBe(newer);
    expect(conflicts).toHaveLength(1);
    expect(recoveryDraftSnapshot(conflicts[0]).tasks.t1.title).toBe('Old focused draft');
  });

  it('does not replay a draft into a deleted task and still retains its original task for recovery', () => {
    const drafts = new Map();
    stageTextDraft(drafts, state(), 't1', 'description', 'Keep this text', now);
    const result = mergeTextDrafts({ tasks: {}, plans: {} }, drafts.values());
    expect(result.snapshot.tasks).toEqual({});
    expect(recoveryDraftSnapshot(result.conflicts[0]).tasks.t1.description).toBe('Keep this text');
  });

  it('accepts its own queued intermediate commit while newer typing waits for React to commit', () => {
    const original = state();
    const drafts = new Map();
    stageTextDraft(drafts, original, 't1', 'title', 'First blur commit', now);
    drafts.get('t1').pendingCommits.push({ title: 'First blur commit' });
    stageTextDraft(drafts, original, 't1', 'title', 'Further typing', now);
    const acknowledged = { ...original, tasks: { t1: { ...original.tasks.t1, title: 'First blur commit' } } };
    const result = mergeTextDrafts(acknowledged, drafts.values());
    expect(result.conflicts).toEqual([]);
    expect(result.snapshot.tasks.t1.title).toBe('Further typing');
  });

  it('compares only touched draft fields when deciding whether a released candidate conflicts', () => {
    const candidate = { fields: [{ taskId: 't1', values: { title: 'Saved draft' } }] };
    expect(releasedDraftConflicts(candidate, { tasks: { t1: { title: 'Saved draft', description: 'New description' } } })).toBe(false);
    expect(releasedDraftConflicts(candidate, { tasks: { t1: { title: 'Newer title' } } })).toBe(true);
    expect(releasedDraftConflicts(candidate, { tasks: {} })).toBe(true);
  });

  it('rejects fields outside title/description and missing tasks', () => {
    const drafts = new Map();
    expect(stageTextDraft(drafts, state(), 't1', 'completed', 'true', now)).toBe(false);
    expect(stageTextDraft(drafts, state(), 'missing', 'title', 'text', now)).toBe(false);
    expect(drafts.size).toBe(0);
  });
});
