import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import App from '../App';
import { renderReady } from './renderReady';
import { ToastContainer } from '../components/ui/Toast';

// Automated accessibility checks over the real app. jsx-a11y catches static
// markup mistakes; axe catches the composed result — missing names on rendered
// controls, broken roles, orphaned labels — which is where the last round of
// review findings actually lived.
//
// Scoped to the rules that are meaningful in jsdom: it does no layout or
// painting, so colour-contrast and anything geometric can't be evaluated here.
const RULES = {
  rules: {
    'color-contrast': { enabled: false },
    region: { enabled: false },          // app shell isn't landmark-partitioned yet
  },
};

const noViolations = (results) => {
  const v = results.violations ?? [];
  const detail = v.map(x => `${x.id}: ${x.nodes.length} node(s) — ${x.help}`).join('\n');
  expect(v, detail).toHaveLength(0);
};

describe('accessibility (axe)', () => {
  it('board view has no violations', async () => {
    const { container } = await renderReady(<App />);
    noViolations(await axe(container, RULES));
  });

  it('task drawer has no violations', async () => {
    const user = userEvent.setup();
    const { container } = await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    await screen.findByLabelText('Task title');
    noViolations(await axe(container, RULES));
  });

  it('my tasks view has no violations', async () => {
    const user = userEvent.setup();
    const { container } = await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /my tasks/i }));
    await screen.findAllByRole('button', { name: /^open task:/i });
    noViolations(await axe(container, RULES));
  });

  it('schedule view has no violations', async () => {
    const user = userEvent.setup();
    const { container } = await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /^schedule$/i }));
    await screen.findByRole('button', { name: 'Previous month' });
    noViolations(await axe(container, RULES));
  });

  it('filter panel has no violations', async () => {
    const user = userEvent.setup();
    const { container } = await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /^filter/i }));
    await screen.findByRole('button', { name: 'Overdue' });
    noViolations(await axe(container, RULES));
  });

  it('command palette has no violations', async () => {
    const user = userEvent.setup();
    const { container } = await renderReady(<App />);
    await user.keyboard('{Control>}k{/Control}');
    await screen.findByLabelText('Command palette search');
    noViolations(await axe(container, RULES));
  });
});

// Closed surfaces only prove the resting state is clean. Every interactive
// primitive builds its real markup — listboxes, grids, live regions — when it
// OPENS, which is exactly where the previous review found violations.
describe('accessibility (axe) — open states', () => {
  const openDrawer = async (user) => {
    const view = await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    await screen.findByLabelText('Task title');
    return view;
  };

  it('CustomSelect open listbox', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /^bucket:/i }));
    await screen.findByRole('listbox');
    noViolations(await axe(container, RULES));
  });

  it('DatePicker day grid', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /^due date:/i }));
    await screen.findByRole('grid');
    noViolations(await axe(container, RULES));
  });

  it('DatePicker month-selection mode', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /^due date:/i }));
    await user.click(await screen.findByRole('button', { name: /choose a different month/i }));
    noViolations(await axe(container, RULES));
  });

  it('DatePicker year-selection mode', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /^due date:/i }));
    await user.click(await screen.findByRole('button', { name: /choose a different month/i }));
    await user.click(await screen.findByRole('button', { name: /choose a different year/i }));
    noViolations(await axe(container, RULES));
  });

  it('MemberPicker with results', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /^assign$/i }));
    await screen.findByRole('listbox');
    noViolations(await axe(container, RULES));
  });

  it('MemberPicker no-results state', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /^assign$/i }));
    await user.type(await screen.findByLabelText(/search people/i), 'zzzzz');
    await screen.findByText(/no people match/i);
    noViolations(await axe(container, RULES));
  });

  it('TaskDetail new-label form', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /new label/i }));
    await screen.findByRole('group', { name: /label colour/i });
    noViolations(await axe(container, RULES));
  });

  it('meeting controls', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /schedule a meeting/i }));
    await screen.findByLabelText('Meeting subject');
    noViolations(await axe(container, RULES));
  });

  it('meeting time picker open', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /schedule a meeting/i }));
    await user.click(await screen.findByRole('button', { name: /meeting time/i }));
    await screen.findByRole('listbox', { name: /meeting time/i });
    noViolations(await axe(container, RULES));
  });

  it('toast success state', async () => {
    const user = userEvent.setup();
    const { container } = await renderReady(<App />);
    // Creating a bucket raises a success toast into the polite region.
    await user.click(screen.getByRole('button', { name: /add bucket/i }));
    await screen.findByText(/bucket created/i);
    noViolations(await axe(container, RULES));
  });

  // The previous version of this test only produced INLINE join-link validation
  // — it never raised a toast at all, so the assertive region went unchecked.
  // ToastContainer is rendered directly with a real error toast instead.
  it('toast error state', async () => {
    const { container } = render(
      <ToastContainer
        toasts={[{ id: 'e1', message: 'Import failed — that file is not a valid backup.', type: 'error' }]}
        onRemove={() => {}}
      />
    );
    expect(container.querySelector('[data-live="assertive"]')).toHaveTextContent(/import failed/i);
    noViolations(await axe(container, RULES));
  });

  it('toast success and error together', async () => {
    const { container } = render(
      <ToastContainer
        toasts={[
          { id: 's1', message: 'Task created', type: 'success' },
          { id: 'e1', message: 'Storage is full', type: 'error' },
        ]}
        onRemove={() => {}}
      />
    );
    expect(container.querySelector('[data-live="polite"]')).toHaveTextContent('Task created');
    expect(container.querySelector('[data-live="assertive"]')).toHaveTextContent('Storage is full');
    noViolations(await axe(container, RULES));
  });

  it('bulk selection bar', async () => {
    const user = userEvent.setup();
    const { container } = await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: 'Select Refactor authentication module' }));
    await screen.findByText(/1 selected/);
    noViolations(await axe(container, RULES));
  });

  it('confirm dialog over the drawer', async () => {
    const user = userEvent.setup();
    const { container } = await openDrawer(user);
    await user.click(screen.getByRole('button', { name: /delete task/i }));
    await screen.findByRole('dialog', { name: /delete task/i });
    noViolations(await axe(container, RULES));
  });
});
