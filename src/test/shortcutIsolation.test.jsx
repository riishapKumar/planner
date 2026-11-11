import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

const taskName = 'Refactor authentication module';
const taskCount = () => screen.queryAllByRole('button', { name: /^Open task:/ }).length;

describe('workspace shortcuts respect modal interaction', () => {
  it('does not create or switch tasks when n is pressed on an editor control', async () => {
    const user = userEvent.setup();
    render(<App />);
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
    render(<App />);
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
    render(<App />);
    const before = taskCount();
    screen.getByRole('button', { name: `Open task: ${taskName}` }).focus();
    await user.keyboard('n');
    expect(await screen.findByRole('textbox', { name: 'Task title' })).toHaveValue('New Task');
    await user.keyboard('{Escape}');
    expect(taskCount()).toBe(before + 1);
  });
});
