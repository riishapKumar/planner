import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from './DatePicker';

// date-fns setYear(2028-02-29, 2029) returns 2029-03-01: changing the year of a
// leap day silently rolls the date into March. Every year-changing path has to
// preserve the month and clamp the day instead, or the picker jumps a month and
// can focus a day the user never navigated to.

const LEAP = '2028-02-29';

const setup = (value = LEAP) => {
  const onChange = vi.fn();
  render(<DatePicker value={value} onChange={onChange} placeholder="Due date" />);
  return { onChange, trigger: () => screen.getByRole('button', { name: /^due date:/i }) };
};

const openDays = async (user, s) => { await user.click(s.trigger()); await screen.findByRole('grid'); };
const toMonthMode = async (user) => user.click(screen.getByRole('button', { name: /choose a different month/i }));
const toYearMode = async (user) => user.click(screen.getByRole('button', { name: /choose a different year/i }));
const tabStops = () => screen.getAllByRole('gridcell').filter(c => c.getAttribute('tabindex') === '0');
// The month button carrying aria-current is the month the view is actually on.
const currentMonthButton = () => screen.getAllByRole('button').find(b => b.getAttribute('aria-current') === 'true');

describe('DatePicker — leap day year changes', () => {
  it('selecting a NON-LEAP year from 29 February stays in February', async () => {
    const user = userEvent.setup();
    const s = setup();
    await openDays(user, s);
    await toMonthMode(user);
    await toYearMode(user);
    await user.click(screen.getByRole('button', { name: '2029' }));

    // Back in month mode: the current month must still be February, not March.
    expect(currentMonthButton()).toHaveAccessibleName('February 2029');
  });

  it('shows the February grid and focuses 28 February after picking the month', async () => {
    const user = userEvent.setup();
    const s = setup();
    await openDays(user, s);
    await toMonthMode(user);
    await toYearMode(user);
    await user.click(screen.getByRole('button', { name: '2029' }));
    await user.click(screen.getByRole('button', { name: 'February 2029' }));

    await screen.findByRole('grid', { name: 'February 2029' });
    // 29 February doesn't exist in 2029 — the day clamps to the 28th.
    expect(document.activeElement).toHaveAccessibleName('Wednesday, 28 February 2029');
    expect(tabStops()).toHaveLength(1);
    expect(tabStops()[0]).toBe(document.activeElement);
  });

  it('Next year from February 2028 lands on February 2029', async () => {
    const user = userEvent.setup();
    const s = setup();
    await openDays(user, s);
    await toMonthMode(user);
    await user.click(screen.getByRole('button', { name: /next year, 2029/i }));

    expect(currentMonthButton()).toHaveAccessibleName('February 2029');
  });

  it('Previous year from February 2028 lands on February 2027', async () => {
    const user = userEvent.setup();
    const s = setup();
    await openDays(user, s);
    await toMonthMode(user);
    await user.click(screen.getByRole('button', { name: /previous year, 2027/i }));

    expect(currentMonthButton()).toHaveAccessibleName('February 2027');
  });

  it('Previous year into a non-leap year clamps the focused day to the 28th', async () => {
    const user = userEvent.setup();
    const s = setup();
    await openDays(user, s);
    await toMonthMode(user);
    await user.click(screen.getByRole('button', { name: /previous year, 2027/i }));
    await user.click(screen.getByRole('button', { name: 'February 2027' }));

    await screen.findByRole('grid', { name: 'February 2027' });
    expect(document.activeElement).toHaveAccessibleName('Sunday, 28 February 2027');
    expect(tabStops()).toHaveLength(1);
  });

  it('keeps exactly one tab stop through year -> month -> day', async () => {
    const user = userEvent.setup();
    const s = setup();
    await openDays(user, s);
    await toMonthMode(user);
    await toYearMode(user);
    await user.click(screen.getByRole('button', { name: '2030' }));
    // Focus is predictable at each step, not lost to a detached node.
    expect(document.activeElement).toHaveAccessibleName('February 2030');

    await user.click(screen.getByRole('button', { name: 'February 2030' }));
    await screen.findByRole('grid', { name: 'February 2030' });
    expect(tabStops()).toHaveLength(1);
    expect(tabStops()[0]).toBe(document.activeElement);
    expect(document.activeElement).toHaveAccessibleName('Thursday, 28 February 2030');
  });

  it('leap day survives a leap-to-leap year change', async () => {
    const user = userEvent.setup();
    const s = setup();
    await openDays(user, s);
    await toMonthMode(user);
    await toYearMode(user);
    await user.click(screen.getByRole('button', { name: '2032' }));
    await user.click(screen.getByRole('button', { name: 'February 2032' }));

    await screen.findByRole('grid', { name: 'February 2032' });
    expect(document.activeElement).toHaveAccessibleName('Sunday, 29 February 2032');
  });

  // Guard the existing behaviour: nothing about non-leap dates may change.
  it('does not disturb an ordinary date', async () => {
    const user = userEvent.setup();
    const s = setup('2026-03-15');
    await openDays(user, s);
    await toMonthMode(user);
    await toYearMode(user);
    await user.click(screen.getByRole('button', { name: '2027' }));
    expect(currentMonthButton()).toHaveAccessibleName('March 2027');

    await user.click(screen.getByRole('button', { name: 'March 2027' }));
    await screen.findByRole('grid', { name: 'March 2027' });
    expect(document.activeElement).toHaveAccessibleName('Monday, 15 March 2027');
  });

  it('does not disturb a month-end date rolling into a shorter month', async () => {
    const user = userEvent.setup();
    const s = setup('2026-03-31');
    await openDays(user, s);
    await toMonthMode(user);
    await toYearMode(user);
    await user.click(screen.getByRole('button', { name: '2027' }));
    await user.click(screen.getByRole('button', { name: 'March 2027' }));

    await screen.findByRole('grid', { name: 'March 2027' });
    expect(document.activeElement).toHaveAccessibleName('Wednesday, 31 March 2027');
  });
});
