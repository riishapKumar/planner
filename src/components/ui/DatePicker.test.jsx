import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from './DatePicker';

// A fixed value keeps every date assertion stable regardless of the run date.
// 2026-03-10 is a Tuesday in a month that starts mid-week, so adjacent-month
// padding days are present in the grid.
const VALUE = '2026-03-10';

const setup = (props = {}) => {
  const onChange = vi.fn();
  render(<DatePicker value={VALUE} onChange={onChange} placeholder="Due date" {...props} />);
  return { onChange, trigger: () => screen.getByRole('button', { name: /^due date:/i }) };
};

const open = async (user, s) => { await user.click(s.trigger()); return screen.getByRole('dialog'); };

describe('DatePicker', () => {
  it('names the trigger with its purpose and current value', () => {
    setup();
    expect(screen.getByRole('button', { name: 'Due date: 10 March 2026' })).toBeInTheDocument();
  });

  it('says so when nothing is selected', () => {
    setup({ value: null });
    expect(screen.getByRole('button', { name: 'Due date: none selected' })).toBeInTheDocument();
  });

  it('advertises and wires up the popup', async () => {
    const user = userEvent.setup();
    const s = setup();
    expect(s.trigger()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(s.trigger()).toHaveAttribute('aria-expanded', 'false');

    const dialog = await open(user, s);
    expect(s.trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(s.trigger().getAttribute('aria-controls')).toBe(dialog.id);
  });

  // The old grid announced "1", "2", "3" — useless without a month or weekday.
  it('announces a complete date on every day cell', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    expect(screen.getByRole('gridcell', { name: 'Tuesday, 10 March 2026' })).toBeInTheDocument();
  });

  it('distinguishes adjacent-month days by naming their real month', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    // March 2026 starts on a Sunday, so the grid's trailing cells run into
    // April — several of them, each naming its real month rather than a
    // context-free number.
    const april = screen.getAllByRole('gridcell', { name: /April 2026$/ });
    expect(april.length).toBeGreaterThan(0);
    const march = screen.getAllByRole('gridcell', { name: /March 2026$/ });
    expect(march.length).toBeGreaterThan(0);
  });

  it('marks the selected day with aria-selected, and only that day', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    const selected = screen.getAllByRole('gridcell').filter(c => c.getAttribute('aria-selected') === 'true');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toHaveAccessibleName('Tuesday, 10 March 2026');
  });

  it('exposes today with aria-current', async () => {
    const user = userEvent.setup();
    const s = setup({ value: null });
    await open(user, s);
    const current = screen.getAllByRole('gridcell').filter(c => c.getAttribute('aria-current') === 'date');
    expect(current).toHaveLength(1);
  });

  it('uses coherent grid semantics', async () => {
    const user = userEvent.setup();
    const s = setup();
    const dialog = await open(user, s);
    const grid = within(dialog).getByRole('grid');
    // One header row plus the week rows.
    expect(within(grid).getAllByRole('row').length).toBeGreaterThan(1);
    expect(within(grid).getAllByRole('columnheader')).toHaveLength(7);
  });

  it('keeps exactly one day in the tab sequence', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    const tabbable = screen.getAllByRole('gridcell').filter(c => c.getAttribute('tabindex') === '0');
    expect(tabbable).toHaveLength(1);
  });

  it('starts focus on the selected date', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    expect(screen.getByRole('gridcell', { name: 'Tuesday, 10 March 2026' })).toHaveFocus();
  });

  it.each([
    ['{ArrowRight}', 'Wednesday, 11 March 2026'],
    ['{ArrowLeft}', 'Monday, 9 March 2026'],
    ['{ArrowDown}', 'Tuesday, 17 March 2026'],
    ['{ArrowUp}', 'Tuesday, 3 March 2026'],
    ['{Home}', 'Sunday, 8 March 2026'],
    ['{End}', 'Saturday, 14 March 2026'],
  ])('%s moves focus to %s', async (key, expected) => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.keyboard(key);
    expect(screen.getByRole('gridcell', { name: expected })).toHaveFocus();
  });

  it('PageUp and PageDown move by a month', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.keyboard('{PageDown}');
    expect(screen.getByRole('gridcell', { name: 'Friday, 10 April 2026' })).toHaveFocus();
    await user.keyboard('{PageUp}');
    expect(screen.getByRole('gridcell', { name: 'Tuesday, 10 March 2026' })).toHaveFocus();
  });

  it.each(['{Enter}', ' '])('%s selects the focused day as a local yyyy-MM-dd string', async (key) => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.keyboard('{ArrowRight}');
    await user.keyboard(key);
    // Local, not UTC — a toISOString round-trip would shift this west of UTC.
    expect(s.onChange).toHaveBeenCalledWith('2026-03-11');
  });

  it('Escape closes without selecting and restores focus to the trigger', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(s.onChange).not.toHaveBeenCalled();
    expect(s.trigger()).toHaveFocus();
  });

  it('names the month navigation controls by where they go', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    expect(screen.getByRole('button', { name: /previous month, February 2026/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /next month, April 2026/i })).toBeInTheDocument();
  });

  it('navigates months and updates the grid label', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /next month/i }));
    expect(screen.getByRole('grid', { name: 'April 2026' })).toBeInTheDocument();
  });

  it('exposes the month-selection mode with named months', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));

    expect(screen.getByRole('button', { name: 'January 2026' })).toBeInTheDocument();
    const current = screen.getByRole('button', { name: 'March 2026' });
    expect(current).toHaveAttribute('aria-current', 'true');
  });

  it('exposes the year-selection mode with named years', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));
    await user.click(screen.getByRole('button', { name: /choose a different year/i }));

    expect(screen.getByRole('button', { name: '2026' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: /previous years/i })).toBeInTheDocument();
  });

  it('picking a month returns to the day grid', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));
    await user.click(screen.getByRole('button', { name: 'May 2026' }));
    expect(screen.getByRole('grid', { name: 'May 2026' })).toBeInTheDocument();
  });

  it('the clear control is named and reachable', async () => {
    const user = userEvent.setup();
    const s = setup();
    await user.click(screen.getByRole('button', { name: /clear due date/i }));
    expect(s.onChange).toHaveBeenCalledWith(null);
  });
});
