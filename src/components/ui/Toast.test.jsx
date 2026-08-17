import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastContainer } from './Toast';

// Live regions have no role of their own here (a name on a role-less div is
// prohibited ARIA), so they're located by their politeness setting — which is
// the thing that actually governs how a screen reader announces them.
const polite = (c) => c.querySelector('[data-live="polite"]');
const assertive = (c) => c.querySelector('[data-live="assertive"]');

const toast = (id, message, type) => ({ id, message, type });

describe('ToastContainer', () => {
  it('mounts both live regions before anything is announced', () => {
    // A live region has to exist ahead of its content, or the first message can
    // be missed entirely.
    const { container } = render(<ToastContainer toasts={[]} onRemove={() => {}} />);
    expect(polite(container)).toHaveAttribute('aria-live', 'polite');
    expect(assertive(container)).toHaveAttribute('aria-live', 'assertive');
  });

  it('routes success and info to the polite region', () => {
    const { container } = render(
      <ToastContainer toasts={[toast('1', 'Task created', 'success'), toast('2', 'Reminders on', 'info')]} onRemove={() => {}} />
    );
    expect(polite(container)).toHaveTextContent('Task created');
    expect(polite(container)).toHaveTextContent('Reminders on');
    expect(assertive(container)).toHaveTextContent('');
  });

  it('routes genuine errors to the assertive region', () => {
    const { container } = render(<ToastContainer toasts={[toast('1', 'Import failed', 'error')]} onRemove={() => {}} />);
    expect(assertive(container)).toHaveTextContent('Import failed');
    expect(polite(container)).toHaveTextContent('');
  });

  it('keeps the two kinds apart when both are on screen', () => {
    const { container } = render(
      <ToastContainer toasts={[toast('1', 'Saved fine', 'success'), toast('2', 'Quota exceeded', 'error')]} onRemove={() => {}} />
    );
    expect(polite(container)).toHaveTextContent('Saved fine');
    expect(polite(container)).not.toHaveTextContent('Quota exceeded');
    expect(assertive(container)).toHaveTextContent('Quota exceeded');
  });

  // Only nodes ADDED to a live region are announced. Keeping each toast as its
  // own stably-keyed child means an existing message isn't re-read when a
  // different one arrives or leaves.
  it('does not disturb an existing message when another arrives', () => {
    const first = toast('1', 'First message', 'success');
    const { container, rerender } = render(<ToastContainer toasts={[first]} onRemove={() => {}} />);
    const firstNode = screen.getByText('First message');

    rerender(<ToastContainer toasts={[first, toast('2', 'Second message', 'success')]} onRemove={() => {}} />);

    // Same DOM node, so nothing about the first message changed for a reader.
    expect(screen.getByText('First message')).toBe(firstNode);
    expect(polite(container)).toHaveTextContent('Second message');
  });

  it('does not disturb remaining messages when one is dismissed', () => {
    const keep = toast('1', 'Keep me', 'success');
    const { rerender } = render(
      <ToastContainer toasts={[keep, toast('2', 'Remove me', 'success')]} onRemove={() => {}} />
    );
    const keepNode = screen.getByText('Keep me');

    rerender(<ToastContainer toasts={[keep]} onRemove={() => {}} />);
    expect(screen.getByText('Keep me')).toBe(keepNode);
    expect(screen.queryByText('Remove me')).not.toBeInTheDocument();
  });

  it('gives every dismiss control an accessible name', () => {
    render(<ToastContainer toasts={[toast('1', 'Saved', 'success')]} onRemove={() => {}} />);
    expect(screen.getByRole('button', { name: /dismiss notification/i })).toBeInTheDocument();
  });

  it('dismisses by id', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(<ToastContainer toasts={[toast('abc', 'Saved', 'success')]} onRemove={onRemove} />);
    await user.click(screen.getByRole('button', { name: /dismiss notification/i }));
    expect(onRemove).toHaveBeenCalledWith('abc');
  });
});
