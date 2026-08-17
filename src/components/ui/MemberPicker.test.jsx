import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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

  it('sorts people alphabetically', async () => {
    const user = userEvent.setup();
    const unsorted = {
      z: { id: 'z', name: 'Zoe Adams', color: '#1' },
      a: { id: 'a', name: 'Aaron Blake', color: '#2' },
    };
    render(<MemberPicker members={unsorted} selectedIds={[]} onChange={() => {}} />);
    await openPopover(user);

    const rows = screen.getAllByRole('button').filter(b => /Aaron|Zoe/.test(b.textContent));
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
