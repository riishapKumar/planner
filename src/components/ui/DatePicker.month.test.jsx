import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from './DatePicker';

function setup() {
  const onChange = vi.fn();
  render(<DatePicker value="2028-02-29" onChange={onChange} placeholder="Schedule month" monthOnly compact />);
  return { onChange, trigger: screen.getByRole('button', { name: 'Schedule month: February 2028' }) };
}

describe('shared date picker month navigation', () => {
  it('opens the existing month choices and selects the first local day of the chosen month', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    await user.click(trigger);
    expect(screen.getByRole('button', { name: 'February 2028', exact: true })).toHaveFocus();
    expect(screen.queryByRole('button', { name: /clear/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'July 2028', exact: true }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2028-07-01');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('jumps directly to another year without committing an intermediate month', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: '2028. Choose a different year', exact: true }));
    await user.click(screen.getByRole('button', { name: '2029', exact: true }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'February 2029', exact: true })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'February 2029', exact: true }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2029-02-01');
  });

  it('keeps focus inside the year choices when paging beyond the current year', async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: /Choose a different year/ }));
    await user.click(screen.getByRole('button', { name: /Next years/ }));
    expect(screen.getByRole('button', { name: '2040', exact: true })).toHaveFocus();
  });

  it('Escape cancels navigation and restores focus without changing the selected month', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: /Next year/ }));
    await user.keyboard('{Escape}');
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    expect(screen.getByRole('button', { name: 'February 2028', exact: true })).toHaveFocus();
  });
});
