import { describe, it, expect } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { renderReady } from './renderReady';

const taskName = 'Refactor authentication module';
const taskCount = () => screen.queryAllByRole('button', { name: /^Open task:/ }).length;

describe('workspace shortcuts respect modal interaction', () => {
  it('does not create or switch tasks when n is pressed on an editor control', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    const before = taskCount();
    await user.click(screen.getByRole('button', { name: `Open task: ${taskName}` }));
    const close = screen.getByRole('button', { name: 'Close task details' });
    close.focus();
    await user.keyboard('n');
    expect(screen.getByRole('textbox', { name: 'Task title' })).toHaveValue(taskName);
    await user.keyboard('{Escape}');
    expect(taskCount()).toBe(before);
  });

  it('does not mutate the board behind a deletion confirmation', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: `Open task: ${taskName}` }));
    await user.click(screen.getByRole('button', { name: 'Delete task', exact: true }));
    const confirm = screen.getByRole('dialog', { name: 'Delete task?' });
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.keyboard('n');
    expect(confirm).toHaveTextContent(`"${taskName}" will be permanently deleted.`);
    expect(screen.getByRole('textbox', { name: 'Task title' })).toHaveValue(taskName);
  });

  it('keeps plain board creation shortcuts working outside overlays', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    const before = taskCount();
    screen.getByRole('button', { name: `Open task: ${taskName}` }).focus();
    await user.keyboard('n');
    expect(await screen.findByRole('textbox', { name: 'Task title' })).toHaveValue('New Task');
    await user.keyboard('{Escape}');
    expect(taskCount()).toBe(before + 1);
  });

  it('cannot open mutating palette commands over a pending deletion', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: `Open task: ${taskName}` }));
    await user.click(screen.getByRole('button', { name: 'Delete task', exact: true }));
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('dialog', { name: 'Delete task?' })).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('does not undo task edits while focus is in a property listbox', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: `Open task: ${taskName}` }));
    const title = screen.getByRole('textbox', { name: 'Task title' });
    await user.clear(title);
    await user.type(title, 'A committed task title{Enter}');
    await user.click(screen.getByRole('button', { name: /^Priority:/ }));
    expect(screen.getByRole('listbox', { name: 'Priority' })).toHaveFocus();
    await user.keyboard('{Control>}z{/Control}');
    expect(title).toHaveValue('A committed task title');
  });

  it('keeps the palette shortcut usable for opening and closing on the board', async () => {
    const user = userEvent.setup();
    await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: `Open task: ${taskName}` }));
    await user.keyboard('{Escape}');
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog', { name: 'Command palette' })).toBeInTheDocument();
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).not.toBeInTheDocument();
  });
});
