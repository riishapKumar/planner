import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBDatabase } from 'fake-indexeddb';
import App from '../App';
import { renderReady } from './renderReady';
import { readStoredWorkspace } from './workspaceStorage';

// Higher-level flows than integration.test.jsx — bulk actions, quick filters,
// sorting, the command palette, Escape stacking, storage-failure paths, and
// plan archival. Each test renders the real app on fresh seed data.

describe('Bulk actions', () => {
  it('multi-select → bulk Complete marks tasks done; one Undo reverts', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: 'Select Refactor authentication module' }));
    await user.click(screen.getByRole('button', { name: 'Select Mobile responsive layouts' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Complete' }));
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument(); // bar cleared

    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    expect(await screen.findByRole('button', { name: 'Mark task incomplete' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    expect(await screen.findByRole('button', { name: 'Mark task complete' })).toBeInTheDocument();
  });
});

describe('Task meetings', () => {
  const openTask = async (user) => {
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    return screen.findByRole('button', { name: /schedule a meeting/i });
  };

  it('schedules a meeting and builds a correctly encoded Outlook compose link', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(await openTask(user));

    const link = await screen.findByRole('link', { name: /open in outlook/i });
    const href = link.getAttribute('href');

    expect(href).toMatch(/^https:\/\/outlook\.office\.com\/calendar\/deeplink\/compose\?/);
    // The retired Teams route must never come back — it serves an error page.
    expect(href).not.toContain('teams.microsoft.com');
    // Subject defaults to the task title, space-encoded (never '+').
    expect(href).toContain('Refactor%20authentication%20module');
    expect(href.split('?')[1]).not.toContain('+');
    expect(new URL(href).searchParams.get('online')).toBe('1');

    // First outbound link in the app — must not hand over the opener.
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('offers an Add to calendar fallback that does not depend on any vendor route', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(await openTask(user));

    expect(await screen.findByRole('button', { name: /add to calendar/i })).toBeInTheDocument();
  });

  it('seeds attendees from the task assignees and keeps the rest behind a picker', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(await openTask(user));
    await screen.findByRole('link', { name: /open in outlook/i });

    // The assignee is already invited (a removable chip)…
    expect(await screen.findByRole('button', { name: /remove sam rivera from attendees/i })).toBeInTheDocument();
    // …and the other members are NOT dumped into the layout as toggle chips.
    expect(screen.queryByRole('button', { name: /^add alex chen$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add person/i })).toBeInTheDocument();
  });

  it('adds a non-assignee attendee through the picker', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(await openTask(user));
    await screen.findByRole('link', { name: /open in outlook/i });

    await user.click(screen.getByRole('button', { name: /add person/i }));
    await user.type(screen.getByLabelText(/search people/i), 'Alex');
    await user.click(await screen.findByText('Alex Chen'));

    // Now on the invite, and carried into the Outlook link.
    expect(await screen.findByRole('button', { name: /remove alex chen from attendees/i })).toBeInTheDocument();
    const to = new URL(screen.getByRole('link', { name: /open in outlook/i }).getAttribute('href')).searchParams.get('to');
    expect(to).toContain('alex@company.com');
  });

  it('a pasted join link becomes a Join button; junk does not', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(await openTask(user));

    const input = await screen.findByLabelText('Meeting join link');
    await user.type(input, 'https://teams.microsoft.com/l/meetup-join/19%3ameeting');

    const join = await screen.findByRole('link', { name: /join teams/i });
    expect(join).toHaveAttribute('href', 'https://teams.microsoft.com/l/meetup-join/19%3ameeting');

    await user.clear(input);
    await user.type(input, 'javascript:alert(1)');
    expect(screen.queryByRole('link', { name: /^join/i })).not.toBeInTheDocument();
    expect(await screen.findByText(/valid http\(s\) link/i)).toBeInTheDocument();
  });

  it('removing the meeting returns the section to its empty state', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(await openTask(user));

    expect(await screen.findByLabelText('Meeting subject')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove meeting' }));

    expect(await screen.findByRole('button', { name: /schedule a meeting/i })).toBeInTheDocument();
    expect(screen.queryByLabelText('Meeting subject')).not.toBeInTheDocument();
  });
});

// These six mirror an external review's findings. Each is written as a role or
// accessible-name query on purpose: querying by text is what let the a11y gaps
// through in the first place.
describe('Destructive accuracy', () => {
  it('bucket delete counts ALL tasks, not just the ones a filter leaves visible', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    // Backlog holds 2 tasks, neither overdue, so the preset hides both.
    await user.click(screen.getByRole('button', { name: /^filter/i }));
    await user.click(await screen.findByRole('button', { name: 'Overdue' }));
    await user.click(screen.getByRole('button', { name: /bucket actions for backlog/i }));
    await user.click(await screen.findByRole('button', { name: /^delete bucket$/i }));

    const dialog = await screen.findByRole('dialog');
    // Both Backlog tasks are future-dated, so Overdue hides both: the old bug
    // announced "all 0 task(s)" while deletion still took all 2.
    expect(dialog).toHaveTextContent(/all 2 tasks/i);
    expect(dialog).toHaveTextContent(/2 hidden by the current filter/i);
  });

  it('confirms before deleting a label globally from the task drawer', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));

    // "Frontend" isn't on this task; its delete removes it from every task.
    await user.click(await screen.findByRole('button', { name: /delete label "frontend" from all tasks/i }));

    const dialog = await screen.findByRole('dialog', { name: /delete label/i });
    expect(dialog).toHaveTextContent(/everywhere/i);
    expect(dialog).toHaveTextContent(/removed from \d+ task/i);

    // Cancelling leaves the label alone — deletion is not immediate.
    await user.click(within(dialog).getByRole('button', { name: /cancel/i }));
    expect(await screen.findByRole('button', { name: /^\+ frontend$/i })).toBeInTheDocument();
  });
});

describe('Label colour swatches', () => {
  const openNewLabelForm = async (user) => {
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    await user.click(await screen.findByRole('button', { name: /new label/i }));
  };

  it('names each swatch by colour rather than by hex', async () => {
    const user = userEvent.setup();
    await openNewLabelForm(user);

    const group = screen.getByRole('group', { name: /label colour/i });
    expect(within(group).getByRole('button', { name: 'Red' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Orange' })).toBeInTheDocument();
    expect(within(group).queryByRole('button', { name: /^#/ })).not.toBeInTheDocument();
  });

  it('exposes which swatch is selected, and only one', async () => {
    const user = userEvent.setup();
    await openNewLabelForm(user);

    const group = screen.getByRole('group', { name: /label colour/i });
    const pressed = within(group).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toHaveAccessibleName('Red');   // LABEL_COLORS[0]
  });

  it('is operable from the keyboard and moves the selection', async () => {
    const user = userEvent.setup();
    await openNewLabelForm(user);

    const group = screen.getByRole('group', { name: /label colour/i });
    const green = within(group).getByRole('button', { name: 'Green' });
    green.focus();
    await user.keyboard('{Enter}');

    expect(green).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: 'Red' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('does not signal selection by colour alone', async () => {
    const user = userEvent.setup();
    await openNewLabelForm(user);

    // aria-pressed carries the state for assistive tech; a check mark carries it
    // for anyone who can't tell the swatches apart visually.
    const group = screen.getByRole('group', { name: /label colour/i });
    const selected = within(group).getAllByRole('button').find(b => b.getAttribute('aria-pressed') === 'true');
    expect(selected.querySelector('svg')).toBeTruthy();
  });
});

describe('Accessibility', () => {
  it('names every icon-only control in the default board view', async () => {
    await renderReady(<App />);
    for (const btn of screen.getAllByRole('button')) {
      const name = btn.getAttribute('aria-label') || btn.textContent.trim() || btn.getAttribute('title');
      expect(name, `unnamed button: ${btn.outerHTML.slice(0, 110)}`).toBeTruthy();
    }
  });

  it('exposes calendar navigation by name', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /^schedule$/i }));

    expect(await screen.findByRole('button', { name: 'Previous month' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeInTheDocument();
  });

  it('opens a My Tasks row from the keyboard', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /my tasks/i }));

    // The row was a bare <div onClick> — no role, unreachable by keyboard.
    const row = (await screen.findAllByRole('button', { name: /^open task:/i }))[0];
    row.focus();
    expect(row).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  // A row with button semantics must not swallow keys aimed at the buttons
  // inside it. Focusing the parent (as the earlier test did) can't catch this.
  it('Enter on the My Tasks complete button completes it and does not open the drawer', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /my tasks/i }));

    const toggle = (await screen.findAllByRole('button', { name: /^mark .* complete$/i }))[0];
    const label = toggle.getAttribute('aria-label');
    toggle.focus();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The task flipped, so its toggle now offers the opposite action.
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
  });

  it('Enter on a board card Select button selects it and does not open the drawer', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    screen.getByRole('button', { name: /^select refactor authentication module$/i }).focus();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });

  it('names the checklist toggle and delete controls', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));

    expect(await screen.findByRole('button', { name: /mark "audit current auth flow" complete/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete checklist item "audit current auth flow"/i })).toBeInTheDocument();
  });
});

describe('Bulk selection vs filters', () => {
  // Selection survives filtering on purpose, so a selected-but-hidden task must
  // be disclosed — otherwise a bulk delete silently takes something invisible.
  it('discloses selected tasks the filter has hidden', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: 'Select Refactor authentication module' }));
    expect(screen.getByText(/1 selected/)).toBeInTheDocument();
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument();

    // Overdue hides it (it's future-dated) while it stays selected.
    await user.click(screen.getByRole('button', { name: /^filter/i }));
    await user.click(await screen.findByRole('button', { name: 'Overdue' }));

    expect(screen.queryByText('Refactor authentication module')).not.toBeInTheDocument();
    expect(screen.getByText(/1 selected/)).toBeInTheDocument();
    expect(screen.getByText(/1 hidden/)).toBeInTheDocument();
  });

  it('names the hidden tasks in the bulk delete confirmation', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: 'Select Refactor authentication module' }));
    await user.click(screen.getByRole('button', { name: /^filter/i }));
    await user.click(await screen.findByRole('button', { name: 'Overdue' }));
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/hidden by the current filter/i);
    expect(dialog).toHaveTextContent(/Refactor authentication module/);
  });
});

describe('Quick filters', () => {
  it('Overdue preset shows only overdue incomplete tasks; clearing restores', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: /^filter/i }));
    await user.click(await screen.findByRole('button', { name: 'Overdue' }));

    expect(screen.getByText('API rate limiting & throttling')).toBeInTheDocument();
    expect(screen.queryByText('Refactor authentication module')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /clear all filters/i }));
    expect(await screen.findByText('Refactor authentication module')).toBeInTheDocument();
  });
});

describe('Sorting', () => {
  it('sorting by title reorders cards within a bucket', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    const order = () => screen.getAllByRole('button', { name: /open task:/i }).map(el => el.getAttribute('aria-label'));
    const before = order();
    expect(before.indexOf('Open task: Refactor authentication module'))
      .toBeLessThan(before.indexOf('Open task: Mobile responsive layouts'));

    await user.selectOptions(screen.getByLabelText('Sort tasks'), 'title');

    const after = order();
    expect(after.indexOf('Open task: Mobile responsive layouts'))
      .toBeLessThan(after.indexOf('Open task: Refactor authentication module'));
  });
});

describe('Command palette', () => {
  it('Ctrl+K opens the palette and Enter jumps to the matched plan', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.keyboard('{Control>}k{/Control}');
    const input = await screen.findByLabelText('Command palette search');
    await user.type(input, 'Website Redesign');
    await user.keyboard('{Enter}');

    // Website Redesign's bucket appears → we're on that plan's board.
    expect(await screen.findByText('To Do')).toBeInTheDocument();
  });
});

describe('Escape stacking', () => {
  it('Escape closes the confirm dialog first, then the task drawer', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    await user.click(await screen.findByRole('button', { name: 'Delete task' }));
    expect(await screen.findByText('Delete task?')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByText('Delete task?')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Task title')).toBeInTheDocument(); // drawer survived

    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('Task title')).not.toBeInTheDocument();
  });
});

describe('Storage safety', () => {
  it('unreadable legacy data stays untouched and blocks initialization with raw export available', async () => {
    const raw = '{definitely-not-json';
    localStorage.setItem('planner_v1', raw);
    render(<App />);

    expect(await screen.findByRole('button', { name: 'Export raw stored data', exact: true })).toBeEnabled();
    expect(screen.getByRole('status', { name: 'Read-only workspace', exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More options', exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Workspace not loaded', exact: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export raw stored data', exact: true }).closest('[inert]')).toBeNull();
    expect(localStorage.getItem('planner_v1')).toBe(raw);
    expect(await readStoredWorkspace()).toBeNull();
  });

  it('warns and preserves canonical content when an IndexedDB save fails', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    const before = await readStoredWorkspace();
    const transact = IDBDatabase.prototype.transaction;
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (...args) {
      if (args[1] === 'readwrite') throw new DOMException('Induced canonical save failure', 'QuotaExceededError');
      return transact.apply(this, args);
    });
    try {
      await user.click(screen.getAllByRole('button', { name: /add task/i })[0]);
      await user.type(screen.getByPlaceholderText(/task title/i), 'Doomed edit{Enter}');

      const alert = await screen.findByRole('alert', {}, { timeout: 2000 });
      expect(alert.textContent).toMatch(/aren't being saved/i);
      expect(screen.getByRole('button', { name: 'Export current workspace', exact: true })).toBeEnabled();
      expect(screen.getByText('Doomed edit')).toBeInTheDocument();
      expect((await readStoredWorkspace()).state.tasks).toEqual(before.state.tasks);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Plan archival', () => {
  it('archiving a plan removes it from the sidebar; restore brings it back', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);

    await user.click(screen.getByRole('button', { name: 'Archive Product Roadmap Q1 2026' }));
    expect(screen.queryByRole('button', { name: /^product roadmap/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^archived/i }));
    expect(await screen.findByText('Product Roadmap Q1 2026')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /restore/i }));
    expect(await screen.findByRole('button', { name: /^product roadmap/i })).toBeInTheDocument();
  });
});
