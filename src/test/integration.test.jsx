import { describe, it, expect, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { renderReady } from './renderReady';

// Setup resets canonical IndexedDB; this also clears the legacy import source.
beforeEach(() => localStorage.clear());

describe('Board — create task', () => {
  it('creates a task in a bucket and it appears on the board', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    const addButtons = screen.getAllByRole('button', { name: /add task/i });
    await user.click(addButtons[0]);
    await user.type(screen.getByPlaceholderText(/task title/i), 'Integration test task{Enter}');
    expect(await screen.findByText('Integration test task')).toBeInTheDocument();
  });
});

describe('Task detail — edit title', () => {
  it('editing the title updates the card', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    const titleInput = await screen.findByLabelText('Task title');
    await user.clear(titleInput);
    await user.type(titleInput, 'Renamed by test');
    await user.keyboard('{Escape}');
    expect(await screen.findByText('Renamed by test')).toBeInTheDocument();
    expect(screen.queryByText('Refactor authentication module')).not.toBeInTheDocument();
  });
});

describe('Recurring task — complete generates next occurrence', () => {
  it('completing a weekly task creates a second occurrence', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: implement search indexing/i }));
    // Set Repeat = Weekly via the custom select. The trigger is a button named
    // contextually ("Repeat: Does not repeat"); the choices are listbox options.
    await user.click(screen.getByRole('button', { name: /repeat: does not repeat/i }));
    await user.click(screen.getByRole('option', { name: /^weekly$/i }));
    // Complete it
    await user.click(screen.getByRole('button', { name: /mark task complete/i }));
    await user.keyboard('{Escape}');
    const cards = await screen.findAllByText('Implement search indexing');
    expect(cards).toHaveLength(2);
  });
});

describe('Archive — leaves board, shows in Archived, restores', () => {
  it('archives then restores a task', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: mobile responsive layouts/i }));
    await user.click(screen.getByRole('button', { name: /archive task/i }));
    expect(screen.queryByText('Mobile responsive layouts')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /archived/i }));
    expect(await screen.findByText('Mobile responsive layouts')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /restore/i }));
    await user.click(screen.getByRole('button', { name: /^product roadmap/i }));
    expect(await screen.findByText('Mobile responsive layouts')).toBeInTheDocument();
  });
});

describe('Filters — no-match empty state', () => {
  it('shows the empty state and Clear filters restores the board', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.type(screen.getByLabelText('Search tasks'), 'zzzznomatch');
    expect(await screen.findByText(/no tasks match your filters/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(await screen.findByText('Refactor authentication module')).toBeInTheDocument();
  });
});

describe('Undo / redo — task creation round-trips', () => {
  it('undo removes a created task and redo brings it back', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    const addButtons = screen.getAllByRole('button', { name: /add task/i });
    await user.click(addButtons[0]);
    await user.type(screen.getByPlaceholderText(/task title/i), 'Undoable task{Enter}');
    expect(await screen.findByText('Undoable task')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByText('Undoable task')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(await screen.findByText('Undoable task')).toBeInTheDocument();
  });
});
