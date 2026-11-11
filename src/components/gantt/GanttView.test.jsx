import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GanttView } from './GanttView';
import { contrastRatio } from '../../utils/colors';

let planner;
vi.mock('../../context/PlannerContext', () => ({ usePlanner: () => planner }));

const makeTask = (overrides = {}) => ({
  id: 'dated', bucketId: 'bucket', title: 'Ship the timeline', priority: 'medium',
  startDate: '2028-02-28', dueDate: '2028-02-29', assigneeIds: [], checklist: [],
  completed: false, ...overrides,
});

function setup(tasks = [makeTask()], priorityColor = '#3b82f6', bucketId = 'bucket') {
  planner = {
    state: {
      currentPlanId: 'plan', currentView: 'gantt', members: {},
      priorities: { medium: { name: 'Medium', color: priorityColor } },
    },
    dispatch: vi.fn(),
    getBucketsForPlan: () => [{ id: bucketId, name: 'Delivery', color: '#6366f1' }],
    getTasksForBucket: () => tasks,
    applyFilters: value => value,
  };
  const onTaskClick = vi.fn();
  render(<GanttView onTaskClick={onTaskClick} />);
  return { onTaskClick, dispatch: planner.dispatch };
}

const mouse = (overrides = {}) => ({ pointerId: 1, pointerType: 'mouse', button: 0, isPrimary: true, clientX: 100, ...overrides });
const getBar = () => screen.getByRole('button', { name: /^Open timeline task: Ship the timeline/ });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2028-02-15T12:00:00-08:00'));
});
afterEach(() => vi.useRealTimers());

describe('Gantt task activation', () => {
  it.each([
    ['dated task', makeTask()],
    ['due-only milestone', makeTask({ startDate: null })],
  ])('opens a %s exactly once for each native Enter and Space activation', async (_kind, task) => {
    const { onTaskClick, dispatch } = setup([task]);
    const user = userEvent.setup();
    getBar().focus();
    await user.keyboard('{Enter}');
    expect(onTaskClick).toHaveBeenCalledTimes(1);
    expect(onTaskClick).toHaveBeenLastCalledWith(task);
    await user.keyboard(' ');
    expect(onTaskClick).toHaveBeenCalledTimes(2);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('opens on click rather than pointerup, so mouse activation opens once', () => {
    const { onTaskClick } = setup();
    const bar = getBar();
    fireEvent.pointerDown(bar, mouse());
    fireEvent.pointerUp(bar, mouse());
    expect(onTaskClick).not.toHaveBeenCalled();
    fireEvent.click(bar, { detail: 1 });
    expect(onTaskClick).toHaveBeenCalledTimes(1);
  });

  it('keeps the complete title and completed state available when names are collapsed', async () => {
    const title = 'A long task title that needs the existing task editor to read and edit fully';
    const task = makeTask({ title, completed: true });
    const { onTaskClick } = setup([task]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Collapse task column' }));
    expect(screen.getByRole('button', { name: 'Expand task column' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: `Open task: ${title}, completed` }));
    expect(onTaskClick).toHaveBeenCalledExactlyOnceWith(task);
  });
});

describe('Gantt pointer rescheduling', () => {
  it('shifts both local dates across leap day and suppresses the drag-generated click', () => {
    const { dispatch, onTaskClick } = setup();
    const bar = getBar();
    fireEvent.pointerDown(bar, mouse());
    fireEvent.pointerMove(bar, mouse({ clientX: 144 }));
    fireEvent.pointerUp(bar, mouse({ clientX: 144 }));
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: 'UPDATE_TASK', payload: { id: 'dated', startDate: '2028-03-01', dueDate: '2028-03-02' },
    });
    fireEvent.click(bar, { detail: 1 });
    expect(onTaskClick).not.toHaveBeenCalled();
  });

  it('shifts a due-only milestone without inventing a start date', () => {
    const { dispatch } = setup([makeTask({ startDate: null })]);
    const bar = getBar();
    fireEvent.pointerDown(bar, mouse());
    fireEvent.pointerMove(bar, mouse({ clientX: 122 }));
    fireEvent.pointerUp(bar, mouse({ clientX: 122 }));
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: 'UPDATE_TASK', payload: { id: 'dated', dueDate: '2028-03-01' } });
  });

  it.each(['pointerCancel', 'lostPointerCapture'])('does not commit after %s and keeps subsequent keyboard activation usable', async event => {
    const { dispatch, onTaskClick } = setup();
    const bar = getBar();
    fireEvent.pointerDown(bar, mouse());
    fireEvent.pointerMove(bar, mouse({ clientX: 166 }));
    fireEvent[event](bar, mouse({ clientX: 166 }));
    fireEvent.pointerUp(bar, mouse({ clientX: 166 }));
    fireEvent.click(bar, { detail: 1 });
    expect(dispatch).not.toHaveBeenCalled();
    expect(onTaskClick).not.toHaveBeenCalled();
    bar.focus();
    await userEvent.setup().keyboard('{Enter}');
    expect(onTaskClick).toHaveBeenCalledTimes(1);
  });

  it.each(['touch', 'pen'])('does not reschedule during a %s scrolling gesture', pointerType => {
    const { dispatch } = setup();
    const bar = getBar();
    fireEvent.pointerDown(bar, mouse({ pointerType }));
    fireEvent.pointerMove(bar, mouse({ pointerType, clientX: 188 }));
    fireEvent.pointerUp(bar, mouse({ pointerType, clientX: 188 }));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('ignores another pointer while a mouse drag is active', () => {
    const { dispatch } = setup();
    const bar = getBar();
    fireEvent.pointerDown(bar, mouse());
    fireEvent.pointerMove(bar, mouse({ pointerId: 2, clientX: 200 }));
    fireEvent.pointerUp(bar, mouse({ pointerId: 2, clientX: 200 }));
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.pointerMove(bar, mouse({ clientX: 122 }));
    fireEvent.pointerUp(bar, mouse({ clientX: 122 }));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0].payload.dueDate).toBe('2028-03-01');
  });
});

describe('Gantt rows and timeline range', () => {
  it.each(['constructor', '__proto__', 'toString'])('does not inherit a collapsed flag from bucket ID %s', async bucketId => {
    setup([makeTask()], '#3b82f6', bucketId);
    const user = userEvent.setup();
    const collapse = screen.getByRole('button', { name: 'Collapse bucket: Delivery' });
    expect(collapse).toHaveAttribute('aria-expanded', 'true');
    expect(getBar()).toBeInTheDocument();
    await user.click(collapse);
    expect(screen.queryByRole('button', { name: /^Open timeline task:/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expand bucket: Delivery' }));
    expect(getBar()).toBeInTheDocument();
  });

  it('collapses both names and bars and expands them together', async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Collapse bucket: Delivery' }));
    expect(screen.queryByRole('button', { name: /^Open task:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Open timeline task:/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand bucket: Delivery' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: 'Expand bucket: Delivery' }));
    expect(getBar()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Open task:/ })).toBeInTheDocument();
  });

  it('includes overdue due-only milestones in the timeline rather than placing them offscreen', () => {
    setup([makeTask({ startDate: null, dueDate: '2027-12-01' })]);
    expect(parseFloat(getBar().style.left)).toBeGreaterThanOrEqual(0);
  });

  it('includes future start-only dates in the displayed timeline', () => {
    setup([makeTask({ startDate: '2028-08-01', dueDate: null })]);
    const bar = getBar();
    const rowWidth = parseFloat(bar.closest('[data-gantt-task]').style.gridTemplateColumns.split(' ').at(-1));
    expect(parseFloat(bar.style.left)).toBeLessThan(rowWidth);
  });

  it('tolerates malformed imported colors in bar, priority and bucket render paths', () => {
    setup();
    planner.state.priorities.medium.color = 'not-a-color';
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(getBar().style.backgroundColor).toBe('rgba(156, 163, 175, 0.145)');
  });
});

describe('Gantt duration edge handles', () => {
  const edge = name => screen.getByRole('button', { name: `Resize ${name} date: Ship the timeline` });

  it('previews a new due date and commits one change on release without opening the editor', () => {
    const { dispatch, onTaskClick } = setup();
    const handle = edge('due');
    fireEvent.pointerDown(handle, mouse());
    expect(handle).toHaveFocus();
    fireEvent.pointerMove(handle, mouse({ clientX: 144 }));
    expect(dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('4 days');
    fireEvent.pointerUp(handle, mouse({ clientX: 144 }));
    fireEvent.click(handle, { detail: 1 });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: 'UPDATE_TASK', payload: { id: 'dated', startDate: '2028-02-28', dueDate: '2028-03-02' } });
    expect(onTaskClick).not.toHaveBeenCalled();
  });

  it('moves only the start edge, and prevents it crossing the due date', () => {
    const { dispatch } = setup();
    const handle = edge('start');
    fireEvent.pointerDown(handle, mouse());
    fireEvent.pointerMove(handle, mouse({ clientX: 320 }));
    fireEvent.pointerUp(handle, mouse({ clientX: 320 }));
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: 'UPDATE_TASK', payload: { id: 'dated', startDate: '2028-02-29', dueDate: '2028-02-29' } });
  });

  it.each(['pointerCancel', 'lostPointerCapture'])('cancels edge resizing on %s', event => {
    const { dispatch } = setup();
    const handle = edge('due');
    fireEvent.pointerDown(handle, mouse());
    fireEvent.pointerMove(handle, mouse({ clientX: 188 }));
    fireEvent[event](handle, mouse());
    fireEvent.pointerUp(handle, mouse());
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('supports keyboard resizing and week-sized adjustments without nesting buttons', async () => {
    const { dispatch, onTaskClick } = setup();
    const handle = edge('due');
    handle.focus();
    await userEvent.setup().keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: 'UPDATE_TASK', payload: { id: 'dated', startDate: '2028-02-28', dueDate: '2028-03-07' } });
    expect(handle.parentElement.closest('button')).toBeNull();
    expect(onTaskClick).not.toHaveBeenCalled();
  });

  it('allows explicit touch-handle resizing while body touch gestures remain scroll-only', () => {
    const { dispatch } = setup();
    const handle = edge('due');
    fireEvent.pointerDown(handle, mouse({ pointerType: 'touch' }));
    fireEvent.pointerMove(handle, mouse({ pointerType: 'touch', clientX: 122 }));
    fireEvent.pointerUp(handle, mouse({ pointerType: 'touch', clientX: 122 }));
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: 'UPDATE_TASK', payload: { id: 'dated', startDate: '2028-02-28', dueDate: '2028-03-01' } });
  });

  it('cancels an edge gesture with Escape', () => {
    const { dispatch } = setup();
    const handle = edge('due');
    fireEvent.pointerDown(handle, mouse());
    fireEvent.pointerMove(handle, mouse({ clientX: 188 }));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.pointerUp(handle, mouse());
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('Gantt progress tint contrast', () => {
  // jsdom cannot paint. This rendered class contract plus color composition
  // protects the browser reproduction documented in docs/phase0-gantt.md.
  const rgb = value => value.match(/[\d.]+/g).map(Number);
  const hex = channels => '#' + channels.slice(0, 3).map(value => Math.round(value).toString(16).padStart(2, '0')).join('');
  const over = (foreground, alpha, background) => foreground.slice(0, 3).map((value, i) => value * alpha + background[i] * (1 - alpha));

  it.each([
    ['light', '#000000', [255, 255, 255], [31, 41, 55]],
    ['dark', '#ffffff', [17, 24, 39], [243, 244, 246]],
  ])('keeps %s-theme text above AA for the worst-case custom color and full progress', (_theme, color, surface, foreground) => {
    setup([makeTask({ checklist: [{ id: 'check', completed: true }] })], color);
    const bar = getBar();
    const fill = bar.querySelector('[data-gantt-progress]');
    const fillOpacity = Number(fill.className.match(/(?:^|\s)opacity-(\d+)/)[1]) / 100;
    const tint = rgb(bar.style.backgroundColor);
    const background = over(rgb(fill.style.backgroundColor), fillOpacity, over(tint, tint[3], surface));
    expect(contrastRatio(hex(foreground), hex(background))).toBeGreaterThanOrEqual(4.5);

    const hoverOpacity = Number(bar.className.match(/hover:opacity-(\d+)/)[1]) / 100;
    expect(contrastRatio(hex(over(foreground, hoverOpacity, surface)), hex(over(background, hoverOpacity, surface)))).toBeGreaterThanOrEqual(4.5);
  });
});
