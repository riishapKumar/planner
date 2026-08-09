import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

// Higher-level flows than integration.test.jsx — bulk actions, quick filters,
// sorting, the command palette, Escape stacking, storage-failure paths, and
// plan archival. Each test renders the real app on fresh seed data.

describe('Bulk actions', () => {
  it('multi-select → bulk Complete marks tasks done; one Undo reverts', async () => {
    const user = userEvent.setup();
    render(<App />);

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
    render(<App />);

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
    render(<App />);
    await user.click(await openTask(user));

    expect(await screen.findByRole('button', { name: /add to calendar/i })).toBeInTheDocument();
  });

  it('seeds attendees from the task assignees and keeps the rest behind a picker', async () => {
    const user = userEvent.setup();
    render(<App />);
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
    render(<App />);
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
    render(<App />);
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
    render(<App />);
    await user.click(await openTask(user));

    expect(await screen.findByLabelText('Meeting subject')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove meeting' }));

    expect(await screen.findByRole('button', { name: /schedule a meeting/i })).toBeInTheDocument();
    expect(screen.queryByLabelText('Meeting subject')).not.toBeInTheDocument();
  });
});

describe('Quick filters', () => {
  it('Overdue preset shows only overdue incomplete tasks; clearing restores', async () => {
    const user = userEvent.setup();
    render(<App />);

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
    render(<App />);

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
    render(<App />);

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
    render(<App />);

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
  it('corrupt localStorage falls back to seed AND preserves the unreadable blob', async () => {
    localStorage.setItem('planner_v1', '{definitely-not-json');
    render(<App />);

    expect(await screen.findByText('Refactor authentication module')).toBeInTheDocument();
    expect(localStorage.getItem('planner_v1_backup_unreadable')).toBe('{definitely-not-json');
  });

  it('shows a persistent warning banner when saving throws (quota)', async () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      const user = userEvent.setup();
      render(<App />);

      // Any edit schedules the debounced save, which fails and flips the flag.
      await user.click(screen.getAllByRole('button', { name: /add task/i })[0]);
      await user.type(screen.getByPlaceholderText(/task title/i), 'Doomed edit{Enter}');

      const alert = await screen.findByRole('alert', {}, { timeout: 2000 });
      expect(alert.textContent).toMatch(/aren't being saved/i);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Plan archival', () => {
  it('archiving a plan removes it from the sidebar; restore brings it back', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Archive Product Roadmap Q1 2026' }));
    expect(screen.queryByRole('button', { name: /^product roadmap/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^archived/i }));
    expect(await screen.findByText('Product Roadmap Q1 2026')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /restore/i }));
    expect(await screen.findByRole('button', { name: /^product roadmap/i })).toBeInTheDocument();
  });
});
