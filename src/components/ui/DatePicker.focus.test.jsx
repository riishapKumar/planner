import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from './DatePicker';

// Roving-tabindex invariants under toolbar navigation and mode changes. The day
// grid must always expose exactly one tab stop, and every transition has to
// leave DOM focus somewhere predictable — otherwise a keyboard user navigating
// a few months lands in a grid they cannot tab into at all.

const VALUE = '2026-03-10';

const setup = (props = {}) => {
  const onChange = vi.fn();
  render(<DatePicker value={VALUE} onChange={onChange} placeholder="Due date" {...props} />);
  return { onChange, trigger: () => screen.getByRole('button', { name: /^due date:/i }) };
};
const open = async (user, s) => { await user.click(s.trigger()); await screen.findByRole('grid'); };

// The single source of truth for the invariant.
const tabStops = () => screen.getAllByRole('gridcell').filter(c => c.getAttribute('tabindex') === '0');

describe('DatePicker — roving tabindex across toolbar navigation', () => {
  it('keeps exactly one tab stop after a single month step', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /next month/i }));
    expect(tabStops()).toHaveLength(1);
  });

  it('keeps exactly one tab stop after navigating far past the focused day', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    // Four months forward: 10 March is no longer rendered in any cell.
    for (let i = 0; i < 4; i += 1) await user.click(screen.getByRole('button', { name: /next month/i }));
    expect(screen.queryByRole('gridcell', { name: 'Tuesday, 10 March 2026' })).not.toBeInTheDocument();
    expect(tabStops()).toHaveLength(1);
  });

  it('keeps exactly one tab stop navigating backwards too', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    for (let i = 0; i < 5; i += 1) await user.click(screen.getByRole('button', { name: /previous month/i }));
    expect(tabStops()).toHaveLength(1);
  });

  it('keeps exactly one tab stop after a full year of stepping', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    for (let i = 0; i < 13; i += 1) await user.click(screen.getByRole('button', { name: /next month/i }));
    expect(tabStops()).toHaveLength(1);
  });
});

describe('DatePicker — focus across mode transitions', () => {
  it('entering month mode focuses a month control', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'March 2026' }));
  });

  it('entering year mode focuses the current year', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));
    await user.click(screen.getByRole('button', { name: /choose a different year/i }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '2026' }));
  });

  it('year -> month puts focus back on a month control', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));
    await user.click(screen.getByRole('button', { name: /choose a different year/i }));
    await user.click(screen.getByRole('button', { name: '2027' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'March 2027' }));
  });

  it('choosing a month returns to the day grid and focuses a day in that month', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));
    await user.click(screen.getByRole('button', { name: 'July 2026' }));

    await screen.findByRole('grid', { name: 'July 2026' });
    expect(tabStops()).toHaveLength(1);
    // focusedDay moved into the chosen month, and that day actually has focus.
    expect(document.activeElement.getAttribute('aria-label')).toMatch(/July 2026$/);
    expect(tabStops()[0]).toBe(document.activeElement);
  });

  it('year -> month -> day keeps a single tab stop and real focus', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /choose a different month/i }));
    await user.click(screen.getByRole('button', { name: /choose a different year/i }));
    await user.click(screen.getByRole('button', { name: '2027' }));
    await user.click(screen.getByRole('button', { name: 'November 2027' }));

    await screen.findByRole('grid', { name: 'November 2027' });
    expect(tabStops()).toHaveLength(1);
    expect(document.activeElement.getAttribute('aria-label')).toMatch(/November 2027$/);
  });

  it('arrow keys still work after toolbar navigation', async () => {
    const user = userEvent.setup();
    const s = setup();
    await open(user, s);
    await user.click(screen.getByRole('button', { name: /next month/i }));
    // Toolbar navigation deliberately leaves focus on the button pressed, so
    // reach the grid through its single tab stop first.
    const stop = tabStops()[0];
    stop.focus();
    await user.keyboard('{ArrowRight}');
    expect(tabStops()).toHaveLength(1);
    expect(tabStops()[0]).toBe(document.activeElement);
  });
});
