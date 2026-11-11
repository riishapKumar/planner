import { render, screen, waitFor } from '@testing-library/react';
import { expect } from 'vitest';

// Seed content can render before IndexedDB acquisition/fencing completes.
// Wait for actual edit permission, rather than visibility or disabled alone.
export async function renderReady(ui) {
  const view = render(ui);
  await waitFor(() => {
    const options = screen.getByRole('button', { name: 'More options', exact: true });
    expect(options.closest('[inert]')).toBeNull();
    expect(screen.queryByRole('status', { name: 'Read-only workspace', exact: true })).not.toBeInTheDocument();
  });
  return view;
}
