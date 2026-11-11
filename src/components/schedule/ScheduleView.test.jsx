import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import App from '../../App';
import { renderReady } from '../../test/renderReady';
import { readStoredWorkspace } from '../../test/workspaceStorage';

const NOW = '2028-02-12T12:00:00';
const STAMP = '2028-01-01T00:00:00.000Z';
const longTitle = 'Review the complete mobile calendar workflow including every task beyond the first three';
const makeTask = (id, dueDate, extra = {}) => ({
  id, planId: 'p1', bucketId: 'b1', title: `Scheduled task ${id}`, description: '',
  priority: 'medium', startDate: null, dueDate, assigneeIds: [], labelIds: [],
  checklist: [], notesList: [], recurrence: null, recurrenceEnd: null,
  recurrenceAnchor: null, recurrenceProcessed: false, meeting: null, completed: false, archived: false,
  order: 0, createdAt: STAMP, updatedAt: STAMP, ...extra,
});

function seed({ tasks, search = '', filters = {} } = {}) {
  const records = tasks || Array.from({ length: 5 }, (_, i) => makeTask(`t${i + 1}`, '2028-02-29', {
    title: i === 4 ? longTitle : `Scheduled task ${i + 1}`, completed: i === 3,
  }));
  localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state: {
    plans: { p1: { id: 'p1', name: 'Calendar plan', color: '#6366f1', archived: false, createdAt: STAMP } },
    buckets: { b1: { id: 'b1', planId: 'p1', name: 'Backlog', color: '#6366f1', order: 0 } },
    tasks: Object.fromEntries(records.map(task => [task.id, task])),
    priorities: { medium: { id: 'medium', name: 'Medium', color: '#3b82f6', order: 0 } },
    labels: {}, members: {}, currentPlanId: 'p1', currentView: 'schedule', darkMode: false, sidebarCollapsed: false,
    filters: { search, priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all', ...filters },
  } }));
}

function viewport(mobile) {
  const listeners = new Set();
  const query = {
    matches: mobile, media: '(max-width: 767px)',
    addEventListener: (_event, listener) => listeners.add(listener),
    removeEventListener: (_event, listener) => listeners.delete(listener),
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(query);
  return (next) => {
    query.matches = next;
    for (const listener of listeners) listener({ matches: next });
  };
}

describe('Schedule shared month and year picker', () => {
  it('jumps to a chosen year/month without modifying any task dates', async () => {
    viewport(false);
    seed();
    const user = userEvent.setup();
    await renderReady(<App />);
    const originalTasks = (await readStoredWorkspace()).state.tasks;
    await user.click(screen.getByRole('button', { name: 'Schedule month: February 2028' }));
    await user.click(screen.getByRole('button', { name: '2028. Choose a different year' }));
    await user.click(screen.getByRole('button', { name: '2030', exact: true }));
    await user.click(screen.getByRole('button', { name: 'March 2030', exact: true }));
    expect(screen.getByRole('button', { name: 'Schedule month: March 2030' })).toHaveFocus();
    expect(screen.getByText('No scheduled tasks this month')).toBeInTheDocument();
    expect((await readStoredWorkspace()).state.tasks).toEqual(originalTasks);
    await user.click(screen.getByRole('button', { name: 'Today', exact: true }));
    expect(screen.getByRole('button', { name: 'Schedule month: February 2028' })).toBeInTheDocument();
  });
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Schedule desktop calendar overflow', () => {
  it('opens every task on a date, closes nested layers separately, and restores trigger focus', async () => {
    viewport(false);
    seed();
    const user = userEvent.setup();
    await renderReady(<App />);

    const calendar = screen.getByRole('region', { name: 'Month calendar' });
    expect(within(calendar).getAllByRole('button', { name: /^Open task:/ })).toHaveLength(3);
    const trigger = screen.getByRole('button', { name: '2 more tasks for February 29, 2028' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const list = screen.getByRole('dialog', { name: 'Tasks for February 29, 2028' });
    expect(within(list).getAllByRole('button', { name: /^Open task:/ })).toHaveLength(5);

    const fifth = within(list).getByRole('button', { name: `Open task: ${longTitle}, Medium priority` });
    await user.click(fifth);
    expect(await screen.findByLabelText('Task title')).toHaveValue(longTitle);
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('Task title')).not.toBeInTheDocument();
    expect(list).toBeInTheDocument();
    expect(fifth).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('keeps a full accessible name and title on truncated calendar tasks', async () => {
    viewport(false);
    seed({ tasks: [makeTask('long', '2028-02-29', { title: longTitle })] });
    await renderReady(<App />);
    expect(screen.getByRole('button', { name: `Open task: ${longTitle}, Medium priority` })).toHaveAttribute('title', longTitle);
  });
});

describe('Schedule mobile agenda', () => {
  it('groups all matching tasks by local due date and exposes completion, priority, and full titles', async () => {
    viewport(true);
    seed();
    const user = userEvent.setup();
    await renderReady(<App />);
    const agenda = screen.getByRole('region', { name: 'Schedule agenda' });
    expect(screen.queryByRole('region', { name: 'Month calendar' })).not.toBeInTheDocument();
    expect(within(agenda).getByRole('heading', { name: 'Tuesday, February 29' })).toBeInTheDocument();
    expect(within(agenda).getAllByRole('button', { name: /^Open task:/ })).toHaveLength(5);
    expect(within(agenda).getByText('Completed')).toBeInTheDocument();
    expect(within(agenda).getAllByText('Medium')).toHaveLength(5);
    await user.click(within(agenda).getByRole('button', { name: `Open task: ${longTitle}, Medium priority` }));
    expect(await screen.findByLabelText('Task title')).toHaveValue(longTitle);
  });

  it('distinguishes an empty selected month from tasks hidden by global filters', async () => {
    viewport(true);
    seed({ search: 'no match' });
    const user = userEvent.setup();
    await renderReady(<App />);
    expect(screen.getByText('No matching scheduled tasks')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByText('No scheduled tasks this month')).toBeInTheDocument();
    expect(screen.getByText(/There are no tasks due in March 2028/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByText('No matching scheduled tasks')).toBeInTheDocument();
  });

  it('applies the Board filter path and excludes unscheduled and archived tasks', async () => {
    viewport(true);
    seed({ tasks: [
      makeTask('complete', '2028-02-29', { completed: true }),
      makeTask('open', '2028-02-29'),
      makeTask('unscheduled', null, { completed: true }),
      makeTask('archived', '2028-02-29', { completed: true, archived: true }),
    ], filters: { completionStatus: 'completed' } });
    await renderReady(<App />);
    const agenda = screen.getByRole('region', { name: 'Schedule agenda' });
    expect(within(agenda).getAllByRole('button', { name: /^Open task:/ })).toHaveLength(1);
    expect(within(agenda).getByRole('button', { name: /Scheduled task complete, completed/ })).toBeInTheDocument();
  });

  it('navigates leap-day and December/January boundaries without moving local dates', async () => {
    viewport(true);
    vi.setSystemTime(new Date('2027-12-31T23:30:00'));
    seed({ tasks: [
      makeTask('dec', '2027-12-31'), makeTask('jan', '2028-01-01'),
      makeTask('leap', '2028-02-29'), makeTask('march', '2028-03-01'),
    ] });
    const user = userEvent.setup();
    await renderReady(<App />);
    expect(screen.getByRole('heading', { name: /^Friday, December 31/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'Saturday, January 1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Scheduled task dec/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'Tuesday, February 29' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('heading', { name: 'Wednesday, March 1' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByRole('heading', { name: 'Tuesday, February 29' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByText('December 2027')).toBeInTheDocument();
  });

  it('switches presentations on breakpoint changes without duplicating task controls', async () => {
    const resize = viewport(false);
    seed();
    await renderReady(<App />);
    expect(screen.getByRole('region', { name: 'Month calendar' })).toBeInTheDocument();
    // A real browser emits a MediaQueryList change event rather than relying
    // on CSS hiding duplicated task controls. Invoke that subscribed event.
    act(() => resize(true));
    expect(screen.queryByRole('region', { name: 'Month calendar' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Schedule agenda' })).getAllByRole('button', { name: /^Open task:/ })).toHaveLength(5);
  });

  it('has no structural axe violations in the mobile agenda', async () => {
    viewport(true);
    seed();
    const { container } = await renderReady(<App />);
    const results = await axe(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
