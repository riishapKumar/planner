import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemberPicker } from './MemberPicker';

// A plan big enough that the old "map every member inline" approach wrapped
// into several rows — the case this component exists to solve.
const manyMembers = Object.fromEntries(
  Array.from({ length: 30 }, (_, i) => {
    const id = `m${i}`;
    return [id, { id, name: `Person ${String(i).padStart(2, '0')}`, email: `p${i}@x.com`, color: '#333' }];
  })
);

const few = {
  m1: { id: 'm1', name: 'Alex Chen', email: 'alex@x.com', color: '#111' },
  m2: { id: 'm2', name: 'Jordan Lee', email: 'jordan@x.com', color: '#222' },
  m3: { id: 'm3', name: 'Sam Rivera', color: '#333' },
};

const openPopover = async (user) => user.click(screen.getByRole('button', { name: /assign/i }));

describe('MemberPicker', () => {
  it('renders no member rows until opened, however many members exist', () => {
    render(<MemberPicker members={manyMembers} selectedIds={[]} onChange={() => {}} />);
    // Only the trigger — 30 people are not dumped into the layout.
    expect(screen.queryByText('Person 00')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /assign/i })).toBeInTheDocument();
  });

  it('shows selected people as chips without opening the popover', () => {
    render(<MemberPicker members={few} selectedIds={['m1', 'm2']} onChange={() => {}} />);
    expect(screen.getByText('Alex')).toBeInTheDocument();
    expect(screen.getByText('Jordan')).toBeInTheDocument();
    expect(screen.queryByText('Sam')).not.toBeInTheDocument();
  });

  it('opens a searchable list and filters by name', async () => {
    const user = userEvent.setup();
    render(<MemberPicker members={manyMembers} selectedIds={[]} onChange={() => {}} />);
    await openPopover(user);

    await user.type(screen.getByLabelText(/search people/i), 'Person 07');
    expect(screen.getByText('Person 07')).toBeInTheDocument();
    expect(screen.queryByText('Person 08')).not.toBeInTheDocument();
  });

  it('also matches on email', async () => {
    const user = userEvent.setup();
    render(<MemberPicker members={few} selectedIds={[]} onChange={() => {}} />);
    await openPopover(user);

    await user.type(screen.getByLabelText(/search people/i), 'jordan@');
    expect(screen.getByText('Jordan Lee')).toBeInTheDocument();
    expect(screen.queryByText('Alex Chen')).not.toBeInTheDocument();
  });

  it('reports no matches rather than showing an empty list', async () => {
    const user = userEvent.setup();
    render(<MemberPicker members={few} selectedIds={[]} onChange={() => {}} />);
    await openPopover(user);
    await user.type(screen.getByLabelText(/search people/i), 'zzzz');
    expect(screen.getByText(/no people match/i)).toBeInTheDocument();
  });

  it('ADDS a person to the existing selection instead of replacing it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MemberPicker members={few} selectedIds={['m1']} onChange={onChange} />);
    await openPopover(user);
    await user.click(screen.getByText('Jordan Lee'));

    expect(onChange).toHaveBeenCalledWith(['m1', 'm2']);
  });

  it('deselects an already-selected person from the list', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MemberPicker members={few} selectedIds={['m1', 'm2']} onChange={onChange} />);
    await openPopover(user);
    await user.click(screen.getByText('Alex Chen'));

    expect(onChange).toHaveBeenCalledWith(['m2']);
  });

  it('removes a person via their chip', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MemberPicker members={few} selectedIds={['m1', 'm2']} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: /remove alex chen/i }));

    expect(onChange).toHaveBeenCalledWith(['m2']);
  });

  it('supports arrow keys and Enter', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MemberPicker members={few} selectedIds={[]} onChange={onChange} />);
    await openPopover(user);

    const input = screen.getByLabelText(/search people/i);
    await user.type(input, '{ArrowDown}{Enter}');   // first row is Alex, arrow moves to Jordan
    expect(onChange).toHaveBeenCalledWith(['m2']);
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    render(<MemberPicker members={few} selectedIds={[]} onChange={() => {}} />);
    await openPopover(user);
    expect(screen.getByLabelText(/search people/i)).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText(/search people/i)).not.toBeInTheDocument();
  });

  // The outside-click ref must wrap the trigger as well as the popover. With it
  // on the popover alone, clicking the open trigger read as an outside click:
  // mousedown closed the popover and the click reopened it, so the trigger
  // could never close what it opened.
  it('closes when its own trigger is clicked again', async () => {
    const user = userEvent.setup();
    render(<MemberPicker members={few} selectedIds={[]} onChange={() => {}} />);
    const trigger = screen.getByRole('button', { name: /assign/i });

    await user.click(trigger);
    expect(screen.getByLabelText(/search people/i)).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    await user.click(trigger);
    expect(screen.queryByLabelText(/search people/i)).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('clears the query between openings', async () => {
    const user = userEvent.setup();
    render(<MemberPicker members={few} selectedIds={[]} onChange={() => {}} />);
    await openPopover(user);
    await user.type(screen.getByLabelText(/search people/i), 'alex');
    await user.keyboard('{Escape}');
    await openPopover(user);

    expect(screen.getByLabelText(/search people/i)).toHaveValue('');
  });

  describe('combobox keyboard behaviour', () => {
    const many = {
      a: { id: 'a', name: 'Aaron Blake', email: 'aaron@co.com', color: '#1' },
      b: { id: 'b', name: 'Bella Cruz', email: 'bella@co.com', color: '#2' },
      c: { id: 'c', name: 'Caleb Dane', email: 'caleb@co.com', color: '#3' },
    };
    const activeName = () => {
      const input = screen.getByLabelText(/search people/i);
      return document.getElementById(input.getAttribute('aria-activedescendant'))?.textContent ?? '';
    };

    it('wires the search field to the results as a combobox', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={many} selectedIds={[]} onChange={() => {}} />);
      await openPopover(user);

      const input = screen.getByRole('combobox', { name: /search people/i });
      expect(input).toHaveAttribute('aria-expanded', 'true');
      expect(input.getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
    });

    it('ArrowDown/ArrowUp move the active result without moving focus', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={many} selectedIds={[]} onChange={() => {}} />);
      await openPopover(user);
      const input = screen.getByLabelText(/search people/i);

      expect(activeName()).toMatch(/Aaron/);
      await user.keyboard('{ArrowDown}');
      expect(activeName()).toMatch(/Bella/);
      await user.keyboard('{ArrowUp}');
      expect(activeName()).toMatch(/Aaron/);
      // Focus never leaves the field being typed in.
      expect(input).toHaveFocus();
    });

    it('Home and End jump to the ends of the results', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={many} selectedIds={[]} onChange={() => {}} />);
      await openPopover(user);

      await user.keyboard('{End}');
      expect(activeName()).toMatch(/Caleb/);
      await user.keyboard('{Home}');
      expect(activeName()).toMatch(/Aaron/);
    });

    it('Enter toggles the active member on and off', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      const { rerender } = render(<MemberPicker members={many} selectedIds={[]} onChange={onChange} />);
      await openPopover(user);

      await user.keyboard('{ArrowDown}{Enter}');
      expect(onChange).toHaveBeenLastCalledWith(['b']);

      // The popover stays open and the active result stays put, so a second
      // Enter toggles the same person back off.
      rerender(<MemberPicker members={many} selectedIds={['b']} onChange={onChange} />);
      await user.keyboard('{Enter}');
      expect(onChange).toHaveBeenLastCalledWith([]);
    });

    it('marks selected results with aria-selected', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={many} selectedIds={['b']} onChange={() => {}} />);
      await openPopover(user);

      const selected = screen.getAllByRole('option').filter(o => o.getAttribute('aria-selected') === 'true');
      expect(selected).toHaveLength(1);
      expect(selected[0]).toHaveTextContent('Bella Cruz');
    });

    it('announces the empty state rather than only drawing it', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={many} selectedIds={[]} onChange={() => {}} />);
      await openPopover(user);
      await user.type(screen.getByLabelText(/search people/i), 'zzzz');

      expect(screen.getByRole('status')).toHaveTextContent(/no people match/i);
      expect(screen.queryAllByRole('option')).toHaveLength(0);
    });

    it('Escape closes and returns focus to the trigger', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={many} selectedIds={[]} onChange={() => {}} />);
      const trigger = screen.getByRole('button', { name: /assign/i });
      await user.click(trigger);
      await user.keyboard('{Escape}');

      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    });

    it('keeps selected chips separately operable', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<MemberPicker members={many} selectedIds={['a']} onChange={onChange} noun="assignees" />);
      await user.click(screen.getByRole('button', { name: /remove aaron blake from assignees/i }));
      expect(onChange).toHaveBeenCalledWith([]);
    });

    // Regression guard from the previous round — searching on a non-string
    // email used to throw inside the filter.
    it('a malformed email does not break search', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={{ x: { id: 'x', name: 'Odd Person', email: 42, color: '#1' } }} selectedIds={[]} onChange={() => {}} />);
      await openPopover(user);
      await user.type(screen.getByLabelText(/search people/i), 'zzz');
      expect(screen.getByRole('status')).toBeInTheDocument();
    });
  });


  describe('popup relationship and long lists', () => {
    const lots = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => {
        const id = 'm' + String(i).padStart(2, '0');
        return [id, { id, name: 'Person ' + String(i).padStart(2, '0'), email: id + '@co.com', color: '#1' }];
      })
    );

    it('the trigger controls a real, named dialog', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={lots} selectedIds={[]} onChange={() => {}} />);
      const trigger = screen.getByRole('button', { name: /assign/i });

      // Closed: it claims a popup but controls nothing yet.
      expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
      expect(trigger).not.toHaveAttribute('aria-controls');

      await user.click(trigger);
      const dialog = screen.getByRole('dialog', { name: /assign/i });
      expect(trigger.getAttribute('aria-controls')).toBe(dialog.id);
      expect(dialog.id).toBeTruthy();
    });

    it('the dialog contains the combobox and the listbox it controls', async () => {
      const user = userEvent.setup();
      render(<MemberPicker members={lots} selectedIds={[]} onChange={() => {}} />);
      await user.click(screen.getByRole('button', { name: /assign/i }));

      const dialog = screen.getByRole('dialog');
      const combobox = within(dialog).getByRole('combobox');
      const listbox = within(dialog).getByRole('listbox');
      expect(combobox.getAttribute('aria-controls')).toBe(listbox.id);
    });

    it('scrolls the active option into view as the keyboard moves it', async () => {
      const user = userEvent.setup();
      // jsdom has no layout, so scrollIntoView is stubbed and observed rather
      // than measured — the assertion is that the component asks for it, with
      // the right options, for the option that just became active.
      const calls = [];
      const proto = window.HTMLElement.prototype;
      const original = proto.scrollIntoView;
      proto.scrollIntoView = function (opts) { calls.push({ el: this, opts }); };
      try {
        render(<MemberPicker members={lots} selectedIds={[]} onChange={() => {}} />);
        await user.click(screen.getByRole('button', { name: /assign/i }));
        calls.length = 0;

        await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
        expect(calls.length).toBeGreaterThan(0);

        const last = calls[calls.length - 1];
        expect(last.opts).toEqual({ block: 'nearest' });
        // It scrolled the row the input is actually pointing at.
        const activeId = screen.getByRole('combobox').getAttribute('aria-activedescendant');
        expect(last.el.id).toBe(activeId);
      } finally {
        proto.scrollIntoView = original;
      }
    });

    it('End jumps to the last option and scrolls it into view', async () => {
      const user = userEvent.setup();
      const calls = [];
      const proto = window.HTMLElement.prototype;
      const original = proto.scrollIntoView;
      proto.scrollIntoView = function (opts) { calls.push({ el: this, opts }); };
      try {
        render(<MemberPicker members={lots} selectedIds={[]} onChange={() => {}} />);
        await user.click(screen.getByRole('button', { name: /assign/i }));
        calls.length = 0;

        await user.keyboard('{End}');
        const activeId = screen.getByRole('combobox').getAttribute('aria-activedescendant');
        expect(document.getElementById(activeId)).toHaveTextContent('Person 39');
        expect(calls[calls.length - 1].el.id).toBe(activeId);
      } finally {
        proto.scrollIntoView = original;
      }
    });

    it('survives an environment without scrollIntoView', async () => {
      const user = userEvent.setup();
      const proto = window.HTMLElement.prototype;
      const original = proto.scrollIntoView;
      delete proto.scrollIntoView;
      try {
        render(<MemberPicker members={lots} selectedIds={[]} onChange={() => {}} />);
        await user.click(screen.getByRole('button', { name: /assign/i }));
        await user.keyboard('{ArrowDown}');
        expect(screen.getByRole('listbox')).toBeInTheDocument();
      } finally {
        proto.scrollIntoView = original;
      }
    });
  });

  it('sorts people alphabetically', async () => {
    const user = userEvent.setup();
    const unsorted = {
      z: { id: 'z', name: 'Zoe Adams', color: '#1' },
      a: { id: 'a', name: 'Aaron Blake', color: '#2' },
    };
    render(<MemberPicker members={unsorted} selectedIds={[]} onChange={() => {}} />);
    await openPopover(user);

    // Results are listbox options now, not buttons.
    const rows = screen.getAllByRole('option').filter(b => /Aaron|Zoe/.test(b.textContent));
    expect(rows[0]).toHaveTextContent('Aaron Blake');
  });

  // Two pickers can be on screen at once (assignees + meeting attendees) and a
  // person can be in both, so the remove controls must not share a name.
  it('scopes the remove control name with the noun when given', () => {
    render(<MemberPicker members={few} selectedIds={['m1']} onChange={() => {}} noun="attendees" />);
    expect(screen.getByRole('button', { name: 'Remove Alex Chen from attendees' })).toBeInTheDocument();
  });

  it('falls back to a bare remove name without a noun', () => {
    render(<MemberPicker members={few} selectedIds={['m1']} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Remove Alex Chen' })).toBeInTheDocument();
  });

  it('shows an empty-state hint when nobody is assigned', () => {
    render(<MemberPicker members={few} selectedIds={[]} onChange={() => {}} emptyText="No one assigned" />);
    expect(screen.getByText(/no one assigned/i)).toBeInTheDocument();
  });

  describe('filter mode (allowUnassigned)', () => {
    it('renders an Unassigned toggle that is independent of people', async () => {
      const user = userEvent.setup();
      const onToggleUnassigned = vi.fn();
      render(
        <MemberPicker members={few} selectedIds={[]} onChange={() => {}}
          allowUnassigned unassignedSelected={false} onToggleUnassigned={onToggleUnassigned} />
      );
      await user.click(screen.getByRole('button', { name: /unassigned/i }));
      expect(onToggleUnassigned).toHaveBeenCalled();
    });

    it('hides the empty-state hint in filter mode', () => {
      render(
        <MemberPicker members={few} selectedIds={[]} onChange={() => {}}
          allowUnassigned unassignedSelected={false} onToggleUnassigned={() => {}} />
      );
      expect(screen.queryByText(/no one assigned/i)).not.toBeInTheDocument();
    });
  });
});
