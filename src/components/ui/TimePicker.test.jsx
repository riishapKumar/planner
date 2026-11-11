import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TimePicker, to12h } from './TimePicker';

describe('to12h', () => {
  it('converts 24h to a 12h display string', () => {
    expect(to12h('09:00')).toBe('9:00 AM');
    expect(to12h('13:30')).toBe('1:30 PM');
    expect(to12h('00:15')).toBe('12:15 AM');
    expect(to12h('12:00')).toBe('12:00 PM');
    expect(to12h('23:45')).toBe('11:45 PM');
  });

  it('falls back to a default rather than rendering NaN', () => {
    expect(to12h(undefined)).toBe('9:00 AM');
  });
});

describe('TimePicker', () => {
  it('moves focus to the current option and supports arrow selection from the listbox', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TimePicker value="09:00" onChange={onChange} ariaLabel="Meeting time" />);
    const trigger = screen.getByRole('button', { name: 'Meeting time' });
    await user.click(trigger);
    expect(screen.getByRole('listbox', { name: 'Meeting time' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('09:15');
    expect(trigger).toHaveFocus();
  });

  it('cannot open while disabled because a meeting date is missing', async () => {
    const user = userEvent.setup();
    render(<TimePicker value="09:00" onChange={() => {}} disabled />);
    expect(screen.getByRole('button', { name: 'Time' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Time' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes on a second trigger click instead of reopening after blur', async () => {
    const user = userEvent.setup();
    render(<TimePicker value="09:00" onChange={() => {}} />);
    const trigger = screen.getByRole('button', { name: 'Time' });
    await user.click(trigger);
    expect(screen.getByRole('listbox')).toHaveFocus();
    await user.click(trigger);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('lets Tab close the list and reach the next control', async () => {
    const user = userEvent.setup();
    render(<><TimePicker value="09:00" onChange={() => {}} /><button>After picker</button></>);
    await user.click(screen.getByRole('button', { name: 'Time' }));
    await user.tab();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'After picker' })).toHaveFocus();
  });

  it('does not automatically scroll the list when a pointer hovers an option', async () => {
    const user = userEvent.setup();
    const original = HTMLElement.prototype.scrollIntoView;
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      render(<TimePicker value="09:00" onChange={() => {}} />);
      await user.click(screen.getByRole('button', { name: 'Time' }));
      const openedCalls = scroll.mock.calls.length;
      await user.hover(screen.getByRole('option', { name: '10:00 AM' }));
      expect(scroll.mock.calls.length).toBe(openedCalls);
    } finally {
      if (original) HTMLElement.prototype.scrollIntoView = original;
      else delete HTMLElement.prototype.scrollIntoView;
    }
  });
  it('shows the current value in 12h form on the trigger', () => {
    render(<TimePicker value="14:30" onChange={() => {}} ariaLabel="Meeting time" />);
    expect(screen.getByRole('button', { name: 'Meeting time' })).toHaveTextContent('2:30 PM');
  });

  it('renders no listbox until opened', () => {
    render(<TimePicker value="09:00" onChange={() => {}} />);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('opens a themed listbox of quarter-hour options', async () => {
    const user = userEvent.setup();
    render(<TimePicker value="09:00" onChange={() => {}} ariaLabel="Meeting time" />);
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(96);       // 24h / 15min
    expect(screen.getByRole('option', { name: '9:15 AM' })).toBeInTheDocument();
  });

  it('emits a 24h HH:mm string, not the display text', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<TimePicker value="09:00" onChange={onChange} ariaLabel="Meeting time" />);
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));
    await user.click(screen.getByRole('option', { name: '2:30 PM' }));

    expect(onChange).toHaveBeenCalledWith('14:30');
  });

  it('closes after picking', async () => {
    const user = userEvent.setup();
    render(<TimePicker value="09:00" onChange={() => {}} ariaLabel="Meeting time" />);
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));
    await user.click(screen.getByRole('option', { name: '10:00 AM' }));

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('marks the current value as the selected option', async () => {
    const user = userEvent.setup();
    render(<TimePicker value="09:00" onChange={() => {}} ariaLabel="Meeting time" />);
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));

    expect(screen.getByRole('option', { name: '9:00 AM' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: '9:15 AM' })).toHaveAttribute('aria-selected', 'false');
  });

  // Imported data can carry any minute; it must not disappear from the list.
  it('includes an off-grid value as an extra option', async () => {
    const user = userEvent.setup();
    render(<TimePicker value="09:07" onChange={() => {}} ariaLabel="Meeting time" />);
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));

    expect(screen.getByRole('option', { name: '9:07 AM' })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(97);
  });

  // Escape goes through the shared useEscapeClose stack (document-level,
  // topmost-only) rather than a wrapper keydown handler, so it closes this
  // popover and leaves any drawer behind it open.
  it('closes on Escape from the shared stack', async () => {
    const user = userEvent.setup();
    render(<TimePicker value="09:00" onChange={() => {}} ariaLabel="Meeting time" />);
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('does not close an overlay underneath it on the same Escape', async () => {
    const user = userEvent.setup();
    const drawerClose = vi.fn();
    const { useEscapeClose } = await import('../../hooks/useEscapeClose');
    const Drawer = () => { useEscapeClose(true, drawerClose); return null; };

    render(<><Drawer /><TimePicker value="09:00" onChange={() => {}} ariaLabel="Meeting time" /></>);
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));
    fireEvent.keyDown(document.body, { key: 'Escape', bubbles: true });

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(drawerClose).not.toHaveBeenCalled();
  });

  it('closes on an outside click', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <TimePicker value="09:00" onChange={() => {}} ariaLabel="Meeting time" />
        <button>outside</button>
      </div>
    );
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));
    await user.click(screen.getByRole('button', { name: 'outside' }));

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
