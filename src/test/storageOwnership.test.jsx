import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PlannerProvider, usePlanner } from '../context/PlannerContext';
import { generateSeedData } from '../utils/seed';
import App from '../App';

function seed(title = 'Original task') {
  const generated = generateSeedData();
  const state = { ...generated.state, currentPlanId: generated.firstPlanId };
  const task = Object.values(state.tasks)[0];
  task.title = title;
  localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
  return { state, taskId: task.id };
}

function Probe({ name, taskId }) {
  const { state, dispatch, canEdit, ownership, unsavedWorkspaces, recoveryRaw, saveFailed } = usePlanner();
  return <section aria-label={name}>
    <span data-testid={`${name}-title`}>{state.tasks[taskId]?.title}</span>
    <span data-testid={`${name}-permission`}>{canEdit ? 'editable' : ownership}</span>
    <span data-testid={`${name}-unsaved`}>{unsavedWorkspaces.map(snapshot => snapshot.tasks[taskId]?.title).join(',')}</span>
    <span data-testid={`${name}-raw`}>{recoveryRaw ?? 'none'}</span>
    <span data-testid={`${name}-save-failed`}>{String(saveFailed)}</span>
    <button onClick={() => dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, title: name } })}>Edit {name}</button>
    <button onClick={() => dispatch({ type: 'TOGGLE_DARK' })}>Preference {name}</button>
  </section>;
}

const stored = () => JSON.parse(localStorage.getItem('planner_v1')).state;

describe('workspace ownership at persistence boundaries', () => {
  it('rejects readonly edits/preferences and reloads the latest data before enabling a waiting tab', async () => {
    const user = userEvent.setup();
    const { taskId } = seed();
    const first = render(<PlannerProvider><Probe name="writer" taskId={taskId} /></PlannerProvider>);
    const second = render(<PlannerProvider><Probe name="reader" taskId={taskId} /></PlannerProvider>);
    expect(screen.getByTestId('writer-permission')).toHaveTextContent('editable');
    expect(screen.getByTestId('reader-permission')).toHaveTextContent('readonly');
    await user.click(screen.getByRole('button', { name: 'Edit reader' }));
    await user.click(screen.getByRole('button', { name: 'Preference reader' }));
    expect(screen.getByTestId('reader-title')).toHaveTextContent('Original task');
    await user.click(screen.getByRole('button', { name: 'Edit writer' }));
    await waitFor(() => expect(stored().tasks[taskId].title).toBe('writer'));
    first.unmount();
    await waitFor(() => expect(screen.getByTestId('reader-permission')).toHaveTextContent('editable'));
    expect(screen.getByTestId('reader-title')).toHaveTextContent('writer');
    await user.click(screen.getByRole('button', { name: 'Edit reader' }));
    second.unmount(); // owner flush commits its newest state
    expect(stored().tasks[taskId].title).toBe('reader');
  });

  it('never flushes a stale readonly snapshot when that provider unmounts', async () => {
    const user = userEvent.setup();
    const { taskId } = seed();
    const first = render(<PlannerProvider><Probe name="writer" taskId={taskId} /></PlannerProvider>);
    const stale = render(<PlannerProvider><Probe name="reader" taskId={taskId} /></PlannerProvider>);
    await user.click(screen.getByRole('button', { name: 'Edit writer' }));
    await waitFor(() => expect(stored().tasks[taskId].title).toBe('writer'));
    stale.unmount();
    expect(stored().tasks[taskId].title).toBe('writer');
    first.unmount();
  });

  it('releases on pagehide, blocks stale dispatch, and reloads on BFCache pageshow', async () => {
    const user = userEvent.setup();
    const { taskId } = seed();
    render(<PlannerProvider><Probe name="writer" taskId={taskId} /></PlannerProvider>);
    await user.click(screen.getByRole('button', { name: 'Edit writer' }));
    fireEvent(window, new Event('pagehide'));
    expect(stored().tasks[taskId].title).toBe('writer');
    expect(screen.getByTestId('writer-permission')).toHaveTextContent('pending');
    await user.click(screen.getByRole('button', { name: 'Edit writer' }));
    const latest = stored();
    latest.tasks[taskId].title = 'Saved by another tab';
    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state: latest }));
    const event = new Event('pageshow');
    Object.defineProperty(event, 'persisted', { value: true });
    fireEvent(window, event);
    await waitFor(() => expect(screen.getByTestId('writer-permission')).toHaveTextContent('editable'));
    expect(screen.getByTestId('writer-title')).toHaveTextContent('Saved by another tab');
  });

  it('makes unsupported coordination read-only without any repair or initialization write', () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    localStorage.setItem('planner_v1', '{unreadable');
    const set = vi.spyOn(Storage.prototype, 'setItem');
    try {
      const view = render(<App />);
      expect(screen.getByRole('status', { name: 'Read-only workspace' })).toHaveTextContent(/coordination is unavailable/i);
      expect(screen.getByRole('button', { name: 'Export workspace backup' })).toBeInTheDocument();
      view.unmount();
      expect(set).not.toHaveBeenCalled();
    } finally { set.mockRestore(); }
  });

  it('keeps unreadable bytes until explicit reset confirmation', async () => {
    const user = userEvent.setup();
    const raw = '{broken original';
    localStorage.setItem('planner_v1', raw);
    render(<App />);
    expect(screen.getByRole('button', { name: 'Export raw stored data' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset unreadable workspace' }));
    expect(localStorage.getItem('planner_v1')).toBe(raw);
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    expect(localStorage.getItem('planner_v1')).toBe(raw);
    await user.click(screen.getByRole('button', { name: 'Reset unreadable workspace' }));
    await user.click(screen.getByRole('button', { name: 'Reset workspace', exact: true }));
    expect(JSON.parse(localStorage.getItem('planner_v1')).version).toBe(5);
    expect(localStorage.getItem('planner_v1_backup_unreadable')).toBe(raw);
  });

  it('survives startup storage denial and offers the current in-memory export', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError'); });
    try {
      render(<App />);
      expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(/aren't being saved/i);
      expect(screen.getByRole('button', { name: 'Export current workspace' })).toBeInTheDocument();
    } finally { get.mockRestore(); }
  });

  it('retains failed-release edits for export when BFCache restoration loads newer saved content', async () => {
    const user = userEvent.setup();
    const { taskId } = seed();
    render(<PlannerProvider><Probe name="Unsaved edit" taskId={taskId} /></PlannerProvider>);
    await user.click(screen.getByRole('button', { name: 'Edit Unsaved edit' }));
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota'); });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { fireEvent(window, new Event('pagehide')); }
    finally { set.mockRestore(); error.mockRestore(); }
    const latest = stored();
    latest.tasks[taskId].title = 'Saved elsewhere';
    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state: latest }));
    const event = new Event('pageshow');
    Object.defineProperty(event, 'persisted', { value: true });
    fireEvent(window, event);
    await waitFor(() => expect(screen.getByTestId('Unsaved edit-permission')).toHaveTextContent('editable'));
    expect(screen.getByTestId('Unsaved edit-title')).toHaveTextContent('Saved elsewhere');
    expect(screen.getByTestId('Unsaved edit-unsaved')).toHaveTextContent('Unsaved edit');
  });

  it('refreshes reader recovery diagnostics after another tab replaces unreadable data, preserving bytes if reads fail', () => {
    const { state, taskId } = seed('Recovered by another tab');
    const raw = '{unreadable original';
    localStorage.setItem('planner_v1', raw);
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    const view = render(<PlannerProvider><Probe name="reader" taskId={taskId} /></PlannerProvider>);
    expect(screen.getByTestId('reader-raw')).toHaveTextContent(raw);

    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage denied'); });
    try { fireEvent(window, new StorageEvent('storage', { key: 'planner_v1' })); }
    finally { get.mockRestore(); }
    expect(screen.getByTestId('reader-raw')).toHaveTextContent(raw);
    expect(screen.getByTestId('reader-save-failed')).toHaveTextContent('true');

    localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
    const set = vi.spyOn(Storage.prototype, 'setItem');
    try {
      fireEvent(window, new StorageEvent('storage', { key: 'planner_v1' }));
      expect(screen.getByTestId('reader-title')).toHaveTextContent('Recovered by another tab');
      expect(screen.getByTestId('reader-raw')).toHaveTextContent('none');
      expect(screen.getByTestId('reader-save-failed')).toHaveTextContent('false');
      expect(screen.getByTestId('reader-permission')).toHaveTextContent('unsupported');
      view.unmount();
      expect(set).not.toHaveBeenCalled();
    } finally { set.mockRestore(); }
  });
});
