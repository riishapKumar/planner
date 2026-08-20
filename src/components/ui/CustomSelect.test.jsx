import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CustomSelect } from './CustomSelect';

// Behaviour, not attribute-spotting: each test drives the control the way a
// keyboard user would and asserts what actually happened.

const OPTIONS = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Bravo' },
  { value: 'c', label: 'Charlie' },
];

const setup = (props = {}) => {
  const onChange = vi.fn();
  render(<CustomSelect label="Bucket" value="b" onChange={onChange} options={OPTIONS} {...props} />);
  return { onChange, trigger: () => screen.getByRole('button', { name: /^bucket:/i }) };
};

describe('CustomSelect', () => {
  it('names the trigger contextually, not just by the chosen value', () => {
    setup();
    // "Bravo" alone says what is chosen but never what it chooses.
    expect(screen.getByRole('button', { name: 'Bucket: Bravo' })).toBeInTheDocument();
  });

  it('advertises the popup before it is opened', () => {
    const { trigger } = setup();
    expect(trigger()).toHaveAttribute('aria-haspopup', 'listbox');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('opens from the keyboard with ArrowDown and points at the selected option', async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}');

    const listbox = screen.getByRole('listbox');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    // Active position starts on the current selection, not the top of the list.
    const active = document.getElementById(listbox.getAttribute('aria-activedescendant'));
    expect(active).toHaveTextContent('Bravo');
  });

  it.each(['{Enter}', ' '])('opens with %s too', async (key) => {
    const user = userEvent.setup();
    const { trigger } = setup();
    trigger().focus();
    await user.keyboard(key);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('marks the selected option and only that one', async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    await user.click(trigger());
    const selected = screen.getAllByRole('option').filter(o => o.getAttribute('aria-selected') === 'true');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toHaveTextContent('Bravo');
  });

  it('navigates with arrows and selects with Enter', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}');   // open, active = Bravo
    await user.keyboard('{ArrowDown}');   // active = Charlie
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('navigates upward and selects with Space', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}{ArrowUp}');   // open, then up to Alpha
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith('a');
  });

  it('Home and End jump to the ends of the list', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}{End}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('c');

    await user.keyboard('{ArrowDown}{Home}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('a');
  });

  it('does not run past the ends of the list', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith('c');   // clamped at the last option
  });

  it('Escape closes WITHOUT changing the value, and restores focus', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}{ArrowDown}');   // move active off the selection
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    expect(trigger()).toHaveFocus();
  });

  it('restores focus to the trigger after choosing', async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    trigger().focus();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(trigger()).toHaveFocus();
  });

  it('closes when clicking outside', async () => {
    const user = userEvent.setup();
    render(<><CustomSelect label="Bucket" value="a" onChange={() => {}} options={OPTIONS} /><button>outside</button></>);
    await user.click(screen.getByRole('button', { name: /^bucket:/i }));
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'outside' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('selects by mouse as well', async () => {
    const user = userEvent.setup();
    const { onChange, trigger } = setup();
    await user.click(trigger());
    await user.click(screen.getByRole('option', { name: 'Charlie' }));
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('exposes a disabled control and refuses to open', async () => {
    const user = userEvent.setup();
    const { trigger } = setup({ disabled: true });
    expect(trigger()).toBeDisabled();
    await user.click(trigger());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  // Options are driven by aria-activedescendant, so they must NOT also be in
  // the tab sequence — that would be the roving-tabindex pattern half-applied.
  it('keeps options out of the tab sequence', async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    await user.click(trigger());
    for (const opt of screen.getAllByRole('option')) {
      expect(opt).not.toHaveAttribute('tabindex');
    }
  });
});
