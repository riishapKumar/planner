import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { renderReady } from './renderReady';
import { readStoredWorkspace } from './workspaceStorage';
import { RECOVERY_PLAN_NAME, RECOVERY_BUCKET_NAME } from '../context/normalize';

// Normalization is only worth anything if the repaired state actually renders
// and can be worked with. Unit tests prove the object is well-formed; these
// drive the real app on a badly corrupted backup.

const STORAGE_KEY = 'planner_v1';
const persisted = async () => (await readStoredWorkspace()).state;

// One backup carrying most of the corruption classes at once:
//  - a plan whose internal id disagrees with its map key
//  - a bucket referencing that stale plan id
//  - a member and label with stale internal ids, referenced by the task
//  - a task orphaned by a bucket id that no longer exists
//  - null / primitive records mixed into the slices
//  - an impossible date, a non-boolean flag, junk order and timestamps
//  - a meeting missing its start
//  - a filter pointing at a member that no longer exists
const corruptedBackup = () => ({
  version: 4,
  state: {
    plans: {
      p1: { id: 'legacy-plan', name: 'Roadmap', color: '#3b82f6', createdAt: '2026-01-01T00:00:00.000Z' },
      junkPlan: null,
    },
    buckets: {
      b1: { id: 'b1', planId: 'legacy-plan', name: 'In Progress', order: 0 },
      junkBucket: 7,
    },
    members: { m1: { id: 'legacy-member', name: 'Alex Chen', email: 'alex@co.com', color: '#6366f1' } },
    labels: { l1: { id: 'legacy-label', name: 'Frontend', color: '#3b82f6' } },
    priorities: { urgent: { id: 'urgent', name: 'Urgent', color: '#ef4444', order: 0 } },
    tasks: {
      // Healthy once its stale references are remapped.
      kept: {
        id: 'kept', planId: 'legacy-plan', bucketId: 'b1', title: 'Remapped task',
        assigneeIds: ['legacy-member', 'legacy-member'], labelIds: ['legacy-label'],
        priority: 'gone-priority', startDate: '2026-02-31', completed: 'yes',
        order: 'x', createdAt: 'nonsense',
        checklist: [null, { text: 'step one' }],
        meeting: { id: 'mtg', subject: 'Kickoff' },
      },
      // Bucket no longer exists — must survive in Recovered items.
      stranded: { id: 'stranded', planId: 'legacy-plan', bucketId: 'vanished', title: 'Stranded task' },
      junkTask: null,
      alsoJunk: 'not a task',
    },
    filters: { assigneeIds: ['deleted-member'], labelIds: [], priorities: [], search: '', completionStatus: 'all' },
    currentPlanId: 'legacy-plan',
    currentView: 'board',
  },
});

describe('Corrupted backup recovery — rendered app', () => {
  let errorSpy;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(corruptedBackup()));
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
    localStorage.clear();
  });

  it('renders without hitting the error boundary', async () => {
    await renderReady(<App />);
    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
    // The board rendered, so the repaired state survived every consumer.
    expect(screen.getByRole('button', { name: /open task: remapped task/i })).toBeInTheDocument();
  });

  it('remaps stale references so the task keeps its people and labels', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: /open task: remapped task/i }));

    // Member and label survived despite both having stale internal ids, and the
    // duplicated assignee was collapsed to one.
    expect(await screen.findByRole('button', { name: /remove alex chen from assignees/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /remove alex chen from assignees/i })).toHaveLength(1);
    // The label is attached to the task, not merely present in the workspace.
    expect(screen.getByRole('button', { name: /remove label frontend/i })).toBeInTheDocument();
  });

  it('preserves an orphaned task in a Recovered items plan rather than dropping it', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    // Not on the original plan's board…
    expect(screen.queryByRole('button', { name: /open task: stranded task/i })).not.toBeInTheDocument();

    // …but reachable through the recovery plan the normalizer created.
    await user.click(screen.getByRole('button', { name: new RegExp('^' + RECOVERY_PLAN_NAME, 'i') }));
    expect(await screen.findByRole('button', { name: /open task: stranded task/i })).toBeInTheDocument();
    expect(screen.getByText(RECOVERY_BUCKET_NAME)).toBeInTheDocument();
  });

  it('lets the user act on a recovered task and persists the change', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: new RegExp('^' + RECOVERY_PLAN_NAME, 'i') }));
    await user.click(await screen.findByRole('button', { name: /open task: stranded task/i }));

    const title = await screen.findByDisplayValue('Stranded task');
    await user.clear(title);
    // Enter is the drawer's explicit commit path (it blurs the field, and the
    // blur handler is what dispatches the single UPDATE_TASK).
    await user.type(title, 'Rescued and renamed{Enter}');

    expect(await screen.findByDisplayValue('Rescued and renamed')).toBeInTheDocument();

    // The recovered record is addressable by its key, which is what the id
    // rewrite in pass one exists to guarantee. Saves are debounced, so wait for
    // the repaired state to reach canonical IndexedDB. The legacy source is
    // retained for migration/recovery and is not the saved workspace.
    await waitFor(async () => {
      expect((await persisted()).tasks.stranded.title).toBe('Rescued and renamed');
    });
  });

  it('repairs the damaged scalar fields the UI reads', async () => {
    await renderReady(<App />);

    const t = await waitFor(async () => {
      const task = (await persisted()).tasks.kept;
      expect(task.completed).toBe(true);   // proves the repaired state was saved
      return task;
    });

    expect(t.startDate).toBeNull();                       // 2026-02-31 is not a date
    expect(Number.isFinite(t.order)).toBe(true);          // 'x' replaced
    expect(Number.isNaN(Date.parse(t.createdAt))).toBe(false);
    expect(t.priority).toBe('urgent');                    // missing priority fell back
    expect(t.checklist).toHaveLength(1);                  // null entry dropped
    // No date is invented for a meeting that never had a usable one.
    expect(t.meeting.start).toBeNull();
    expect(t.meeting.subject).toBe('Kickoff');
    expect(t.assigneeIds).toEqual(['m1']);                // remapped and de-duplicated
    expect(t.labelIds).toEqual(['l1']);
  });

  it('drops a filter pointing at a member that no longer exists', async () => {
    await renderReady(<App />);
    // Critically NOT [null] — that would be the Unassigned filter and would
    // silently show a different board than the user last left.
    await waitFor(async () => {
      expect((await persisted()).filters.assigneeIds).toEqual([]);
    });
  });

  // MemberPicker search does `(m.email || '').toLowerCase()`. A numeric email
  // survives the `||` and then throws on toLowerCase, taking the drawer down
  // mid-search. Normalizing email to string-or-null is what prevents it.
  it('survives searching the member picker after loading a malformed email', async () => {
    const user = userEvent.setup();
    const backup = corruptedBackup();
    backup.state.members.m1.email = 42;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(backup));

    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: remapped task/i }));
    await user.click(await screen.findByRole('button', { name: /^assign$/i }));

    // The query must NOT match the name: `name.includes(q) || email.includes(q)`
    // short-circuits, so only a non-matching name reaches the email branch —
    // which is exactly where a numeric email blows up.
    await user.type(screen.getByLabelText(/search people/i), 'zzz');

    expect(screen.queryByText(/something went wrong/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/no people match/i)).toBeInTheDocument();
  });

  it('nulls the malformed email rather than rendering it as contact detail', async () => {
    const backup = corruptedBackup();
    backup.state.members.m1.email = 42;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(backup));

    await renderReady(<App />);
    await waitFor(async () => {
      expect((await persisted()).members.m1.email).toBeNull();
    });
  });

  it('logs no unhandled React errors while rendering the repaired state', async () => {
    await renderReady(<App />);
    const messages = errorSpy.mock.calls.map(c => String(c[0]));
    expect(messages.filter(m => /not wrapped in act/i.test(m) === false)).toEqual([]);
  });
});
