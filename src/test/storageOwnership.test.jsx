import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBDatabase } from 'fake-indexeddb';
import { PlannerProvider, usePlanner, createPlannerRepository, SCHEMA_VERSION } from '../context/PlannerContext';
import { generateSeedData } from '../utils/seed';
import { WORKSPACE_LOCK } from '../utils/workspaceLease';
import { WORKSPACE_NOTICE } from '../utils/workspaceRepository';
import { readStoredWorkspace } from './workspaceStorage';
import App from '../App';

function seed(title = 'Original task') {
  const generated = generateSeedData(); const state = { ...generated.state, currentPlanId: generated.firstPlanId };
  const task = Object.values(state.tasks)[0]; task.title = title;
  const raw = JSON.stringify({ version: 5, state }); localStorage.setItem('planner_v1', raw);
  return { state, taskId: task.id, raw };
}
function Probe({ name, taskId }) {
  const { state, dispatch, canEdit, ownership, unsavedWorkspaces, saveFailed } = usePlanner();
  return <section aria-label={name}>
    <span data-testid={`${name}-title`}>{state.tasks[taskId]?.title}</span>
    <span data-testid={`${name}-permission`}>{canEdit ? 'editable' : ownership}</span>
    <span data-testid={`${name}-unsaved`}>{unsavedWorkspaces.map(snapshot => snapshot.tasks[taskId]?.title).join(',')}</span>
    <span data-testid={`${name}-save-failed`}>{String(saveFailed)}</span>
    <button onClick={() => dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, title: name } })}>Edit {name}</button>
    <button onClick={() => dispatch({ type: 'TOGGLE_DARK' })}>Preference {name}</button>
  </section>;
}
const stored = async () => (await readStoredWorkspace()).state;
const ready = name => waitFor(() => expect(screen.getByTestId(`${name}-permission`)).toHaveTextContent('editable'));
const appReady = () => waitFor(() => expect(screen.queryByRole('status', { name: 'Read-only workspace', exact: true })).not.toBeInTheDocument());
const restore = () => { const event = new Event('pageshow'); Object.defineProperty(event, 'persisted', { value: true }); fireEvent(window, event); };
async function otherWriter() {
  const repository = createPlannerRepository(); let release; let resolveReady; let rejectReady;
  const granted = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const held = navigator.locks.request(WORKSPACE_LOCK, { mode: 'exclusive' }, async () => {
    try { const loaded = await repository.acquire({ token: crypto.randomUUID() }); if (loaded.status !== 'ready') throw new Error(loaded.reason); resolveReady(loaded); return new Promise(resolve => { release = resolve; }); }
    catch (error) { rejectReady(error); }
  });
  const loaded = await granted; let revision = loaded.headRevision; let sequence = 0; let wrapper = loaded.wrapper;
  return {
    repository,
    async save(state) { wrapper = { version: SCHEMA_VERSION, state }; const result = await repository.commit({ session: loaded.session, sequence: ++sequence, expectedHeadRevision: revision, wrapper }); revision = result.revision; },
    async close() { repository.finishSync({ session: loaded.session, sequence, wrapper }); release(); await held; await repository.close(); },
  };
}

describe('workspace ownership at persistence boundaries', () => {
  it('rejects readonly mutations and loads the acknowledged final snapshot before takeover', async () => {
    const user = userEvent.setup(); const { taskId } = seed();
    const first = render(<PlannerProvider><Probe name="writer" taskId={taskId} /></PlannerProvider>); await ready('writer');
    const second = render(<PlannerProvider><Probe name="reader" taskId={taskId} /></PlannerProvider>);
    await waitFor(() => expect(screen.getByTestId('reader-permission')).toHaveTextContent('readonly'));
    await user.click(screen.getByRole('button', { name: 'Edit reader' })); await user.click(screen.getByRole('button', { name: 'Preference reader' }));
    expect(screen.getByTestId('reader-title')).toHaveTextContent('Original task');
    await user.click(screen.getByRole('button', { name: 'Edit writer' })); await waitFor(async () => expect((await stored()).tasks[taskId].title).toBe('writer'));
    first.unmount(); await ready('reader'); expect(screen.getByTestId('reader-title')).toHaveTextContent('writer');
    await user.click(screen.getByRole('button', { name: 'Edit reader' })); await waitFor(async () => expect((await stored()).tasks[taskId].title).toBe('reader')); second.unmount();
  });

  it('never writes a stale readonly snapshot on unmount', async () => {
    const user = userEvent.setup(); const { taskId } = seed();
    const first = render(<PlannerProvider><Probe name="writer" taskId={taskId} /></PlannerProvider>); await ready('writer');
    const stale = render(<PlannerProvider><Probe name="reader" taskId={taskId} /></PlannerProvider>);
    await waitFor(() => expect(screen.getByTestId('reader-permission')).toHaveTextContent('readonly'));
    await user.click(screen.getByRole('button', { name: 'Edit writer' })); await waitFor(async () => expect((await stored()).tasks[taskId].title).toBe('writer'));
    const before = await readStoredWorkspace(); stale.unmount(); expect(await readStoredWorkspace()).toEqual(before); first.unmount();
  });

  it('captures before pagehide, rejects stale dispatch and reloads a newer fenced owner on restoration', async () => {
    const user = userEvent.setup(); const { taskId } = seed();
    render(<PlannerProvider><Probe name="writer" taskId={taskId} /></PlannerProvider>); await ready('writer');
    await user.click(screen.getByRole('button', { name: 'Edit writer' })); fireEvent(window, new Event('pagehide'));
    expect(screen.getByTestId('writer-permission')).toHaveTextContent('pending'); await user.click(screen.getByRole('button', { name: 'Edit writer' }));
    const other = await otherWriter(); const latest = await stored(); expect(latest.tasks[taskId].title).toBe('writer');
    latest.tasks[taskId].title = 'Newer writer'; await other.save(latest);
    await act(async () => { await other.close(); }); restore(); await ready('writer');
    expect(screen.getByTestId('writer-title')).toHaveTextContent('Newer writer'); expect(screen.getByTestId('writer-unsaved')).toHaveTextContent('writer');
    expect((await stored()).tasks[taskId].title).toBe('Newer writer');
  });

  it('keeps unsupported coordination read-only without initialization or journal writes', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }); const { raw } = seed(); const set = vi.spyOn(Storage.prototype, 'setItem');
    try {
      const view = render(<App />); await waitFor(() => expect(screen.getByRole('status', { name: 'Read-only workspace' })).toHaveTextContent(/coordination is unavailable/i));
      expect(screen.getByRole('button', { name: 'Export legacy raw data' })).toBeInTheDocument(); view.unmount(); expect(set).not.toHaveBeenCalled(); expect(localStorage.getItem('planner_v1')).toBe(raw);
    } finally { set.mockRestore(); }
  });

  it('preserves malformed legacy bytes through explicit archive-and-reset confirmation', async () => {
    const user = userEvent.setup(); const raw = '{broken original'; localStorage.setItem('planner_v1', raw); render(<App />);
    await screen.findByRole('button', { name: 'Export raw stored data' });
    await user.click(screen.getByRole('button', { name: 'Reset unreadable workspace' })); expect(localStorage.getItem('planner_v1')).toBe(raw);
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true })); expect(localStorage.getItem('planner_v1')).toBe(raw);
    await user.click(screen.getByRole('button', { name: 'Reset unreadable workspace' })); await user.click(screen.getByRole('button', { name: 'Reset workspace', exact: true }));
    await appReady(); expect((await readStoredWorkspace()).version).toBe(SCHEMA_VERSION); expect(localStorage.getItem('planner_v1')).toBe(raw);
    const repository = createPlannerRepository(); expect((await repository.exportStored()).recoveries.some(copy => copy.raw === raw)).toBe(true); await repository.close();
  });

  it('survives denied canonical startup without editing or losing memory export', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError'); });
    try {
      render(<App />); await screen.findByRole('alert', { name: 'Workspace storage needs attention' });
      expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument(); expect(screen.getByRole('status', { name: 'Read-only workspace' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Export legacy raw data' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Export workspace backup', exact: true })).not.toBeInTheDocument();
    } finally { open.mockRestore(); }
  });

  it('automatically restores acknowledged focused text when the optional final journal fails', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); const view = render(<App />); await appReady();
    await user.click(screen.getByRole('button', { name: 'Open task: Original task' })); fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Retained checkpoint text' } });
    const repository = createPlannerRepository();
    await waitFor(async () => expect((await repository.exportStored()).sessions.find(session => session.status === 'open')?.checkpoint?.wrapper.state.tasks[taskId].title).toBe('Retained checkpoint text'));
    await repository.close();
    const nativeSet = Storage.prototype.setItem; const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function(key, value) { if (key.startsWith('planner_final_v1:') && JSON.parse(value).final === true) throw new Error('Final journal quota'); return nativeSet.call(this, key, value); });
    fireEvent(window, new Event('pagehide')); set.mockRestore(); restore();
    await appReady();
    expect(screen.queryByRole('button', { name: 'Recover last saved workspace' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open task: Retained checkpoint text' })).toBeInTheDocument();
    expect((await stored()).tasks[taskId].title).toBe('Retained checkpoint text');
    expect(screen.queryByRole('button', { name: /Export copy/ })).not.toBeInTheDocument();
    view.unmount(); render(<App />); await appReady();
    expect(screen.getByRole('button', { name: 'Open task: Retained checkpoint text' })).toBeInTheDocument();
  });

  it('clears reader diagnostics after canonical reads recover, retaining earlier focused text', async () => {
    const { taskId } = seed(); render(<PlannerProvider><Probe name="reader" taskId={taskId} /></PlannerProvider>); await ready('reader');
    fireEvent(window, new Event('pagehide')); const other = await otherWriter(); const latest = await stored(); latest.tasks[taskId].title = 'Recovered readable state'; await other.save(latest);
    const nativeTransaction = IDBDatabase.prototype.transaction; const denied = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function(...args) { if (args[1] === 'readonly') throw new Error('Denied read'); return nativeTransaction.apply(this, args); });
    restore(); await waitFor(() => expect(screen.getByTestId('reader-save-failed')).toHaveTextContent('true')); denied.mockRestore();
    fireEvent(window, new StorageEvent('storage', { key: WORKSPACE_NOTICE }));
    await waitFor(() => expect(screen.getByTestId('reader-title')).toHaveTextContent('Recovered readable state')); expect(screen.getByTestId('reader-save-failed')).toHaveTextContent('false');
    await act(async () => { await other.close(); });
  });
});
