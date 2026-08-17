import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import App from '../App';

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
    const { container } = render(<App />);
    noViolations(await axe(container, RULES));
  });

  it('task drawer has no violations', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.click(screen.getByRole('button', { name: /open task: refactor authentication module/i }));
    await screen.findByLabelText('Task title');
    noViolations(await axe(container, RULES));
  });

  it('my tasks view has no violations', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.click(screen.getByRole('button', { name: /my tasks/i }));
    await screen.findAllByRole('button', { name: /^open task:/i });
    noViolations(await axe(container, RULES));
  });

  it('schedule view has no violations', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.click(screen.getByRole('button', { name: /^schedule$/i }));
    await screen.findByRole('button', { name: 'Previous month' });
    noViolations(await axe(container, RULES));
  });

  it('filter panel has no violations', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.click(screen.getByRole('button', { name: /^filter/i }));
    await screen.findByRole('button', { name: 'Overdue' });
    noViolations(await axe(container, RULES));
  });

  it('command palette has no violations', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.keyboard('{Control>}k{/Control}');
    await screen.findByLabelText('Command palette search');
    noViolations(await axe(container, RULES));
  });
});
