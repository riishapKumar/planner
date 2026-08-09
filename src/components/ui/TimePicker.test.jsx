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

  it('closes on Escape without bubbling to the surrounding drawer', async () => {
    const user = userEvent.setup();
    const onParentEscape = vi.fn();
    render(
      <div onKeyDown={e => { if (e.key === 'Escape') onParentEscape(); }}>
        <TimePicker value="09:00" onChange={() => {}} ariaLabel="Meeting time" />
      </div>
    );
    await user.click(screen.getByRole('button', { name: 'Meeting time' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onParentEscape).not.toHaveBeenCalled();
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
