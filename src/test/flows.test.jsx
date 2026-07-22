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
