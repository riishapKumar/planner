import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { downloadBackup, downloadRawBackup } from '../utils/backup';

let planner;
vi.mock('../context/PlannerContext', () => ({
  SCHEMA_VERSION: 6,
  PlannerProvider: ({ children }) => children,
  usePlanner: () => planner,
}));
vi.mock('../utils/backup', () => ({ downloadBackup: vi.fn(), downloadRawBackup: vi.fn() }));

const snapshot = { plans: { plan: { id: 'plan', name: 'Earlier plan' } }, tasks: {} };

beforeEach(() => {
  vi.clearAllMocks();
  planner = {
    state: { plans: {}, tasks: {}, priorities: {}, currentPlanId: null, currentView: 'board', darkMode: false },
    dispatch: vi.fn(), getBucketsForPlan: () => [],
    canEdit: false, hasWorkspaceSnapshot: false, ownership: 'unavailable',
    recoveryRaw: null, saveFailed: false, storageProblem: null,
    recoveryCopies: [{ id: 'archive-1', snapshot, durable: true }],
    dismissRecoveryCopy: vi.fn().mockResolvedValue(true),
  };
});

describe('Earlier workspace copies', () => {
  it('exports canonical snapshots or original raw bytes from outside the read-only workspace', async () => {
    const user = userEvent.setup();
    const raw = '{unreadable original bytes';
    planner.recoveryCopies.push({ id: 'archive-raw', raw, durable: true });
    render(<App />);
    const notice = screen.getByRole('region', { name: 'Earlier workspace copies' });
    expect(notice.closest('[inert]')).toBeNull();
    expect(within(notice).getByText(/Your current workspace is unchanged/)).toBeInTheDocument();
    await user.click(within(notice).getByRole('button', { name: 'Export copy 1' }));
    expect(downloadBackup).toHaveBeenCalledExactlyOnceWith(snapshot, 6);
    await user.click(within(notice).getByRole('button', { name: 'Export copy 2' }));
    expect(downloadRawBackup).toHaveBeenCalledExactlyOnceWith(raw);
    expect(planner.dismissRecoveryCopy).not.toHaveBeenCalled();
  });

  it('requires an explicit confirmation before dismissing a copy that has not been exported', async () => {
    const user = userEvent.setup();
    const view = render(<App />);
    await user.click(screen.getByRole('button', { name: 'Dismiss copy 1' }));
    const dialog = screen.getByRole('dialog', { name: 'Dismiss this workspace copy?' });
    expect(within(dialog).getByText(/Export this copy first/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(planner.dismissRecoveryCopy).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Dismiss copy 1' }));
    planner.dismissRecoveryCopy.mockImplementation(async id => {
      planner = { ...planner, recoveryCopies: planner.recoveryCopies.filter(copy => copy.id !== id) };
      view.rerender(<App />);
      return true;
    });
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dismiss copy', exact: true }));
    expect(planner.dismissRecoveryCopy).toHaveBeenCalledExactlyOnceWith('archive-1');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Earlier workspace copies' })).not.toBeInTheDocument());
  });

  it('allows dismissal after export without a second confirmation, keyed to the copy ID', async () => {
    const user = userEvent.setup();
    const view = render(<App />);
    await user.click(screen.getByRole('button', { name: 'Export copy 1' }));
    await user.click(screen.getByRole('button', { name: 'Dismiss copy 1' }));
    expect(planner.dismissRecoveryCopy).toHaveBeenCalledExactlyOnceWith('archive-1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    planner = { ...planner, recoveryCopies: [{ id: 'different-copy', snapshot, durable: true }] };
    view.rerender(<App />);
    await user.click(screen.getByRole('button', { name: 'Dismiss copy 1' }));
    expect(screen.getByRole('dialog', { name: 'Dismiss this workspace copy?' })).toBeInTheDocument();
    expect(planner.dismissRecoveryCopy).toHaveBeenCalledTimes(1);
  });

  it.each([new Error('IDB transaction aborted'), false])('retains a copy and permits retry when durable dismissal fails (%s)', async failure => {
    const user = userEvent.setup();
    if (failure instanceof Error) planner.dismissRecoveryCopy.mockRejectedValueOnce(failure);
    else planner.dismissRecoveryCopy.mockResolvedValueOnce(failure);
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Export copy 1' }));
    await user.click(screen.getByRole('button', { name: 'Dismiss copy 1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This copy could not be dismissed. Try again.');
    expect(screen.getByRole('button', { name: 'Export copy 1' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss copy 1' }));
    expect(planner.dismissRecoveryCopy).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByText('This copy could not be dismissed. Try again.')).not.toBeInTheDocument());
  });

  it('keeps confirmation after a failed download and identifies copies that exist only in this tab', async () => {
    const user = userEvent.setup();
    planner.recoveryCopies[0].durable = false;
    downloadBackup.mockImplementationOnce(() => { throw new Error('Download blocked'); });
    render(<App />);
    expect(screen.getByText('Only in this tab. Export it before closing.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Export copy 1' }));
    expect(await screen.findByText('The backup could not be downloaded. Try exporting it again.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss copy 1' }));
    expect(within(screen.getByRole('dialog')).getByText(/removes the copy from this tab/)).toBeInTheDocument();
    expect(planner.dismissRecoveryCopy).not.toHaveBeenCalled();
  });

  it('does not show the notice when the provider has no distinct copies', () => {
    planner.recoveryCopies = [];
    render(<App />);
    expect(screen.queryByRole('region', { name: 'Earlier workspace copies' })).not.toBeInTheDocument();
  });
});
