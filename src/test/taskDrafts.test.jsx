import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { PlannerProvider, usePlanner, createPlannerRepository, SCHEMA_VERSION } from '../context/PlannerContext';
import { generateSeedData } from '../utils/seed';
import { lastWorkspace } from '../utils/storage';
import { WORKSPACE_LOCK } from '../utils/workspaceLease';
import { JOURNAL_PREFIX, WORKSPACE_NOTICE, DEFAULT_WORKSPACE } from '../utils/workspaceRepository';
import { renderReady } from './renderReady';
import { readStoredWorkspace } from './workspaceStorage';
import * as backup from '../utils/backup';
import { IDBDatabase } from 'fake-indexeddb';

function seed() {
  const generated = generateSeedData();
  const state = { ...generated.state, currentPlanId: generated.firstPlanId };
  const task = Object.values(state.tasks)[0];
  task.title = 'Draft acceptance task'; task.description = 'Original description';
  localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state }));
  return { state, taskId: task.id };
}
const saved = async () => (await readStoredWorkspace()).state;
const restore = () => {
  const event = new Event('pageshow'); Object.defineProperty(event, 'persisted', { value: true }); fireEvent(window, event);
};
const notice = () => fireEvent(window, new StorageEvent('storage', { key: WORKSPACE_NOTICE }));
function finalSnapshot() {
  const entries = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
    .filter(key => key.startsWith(JOURNAL_PREFIX)).map(key => JSON.parse(localStorage.getItem(key))).filter(value => value.final);
  expect(entries).toHaveLength(1);
  return entries[0].wrapper.state;
}
async function readyProbe(taskId) {
  const view = render(<PlannerProvider><Probe taskId={taskId} /></PlannerProvider>);
  await waitFor(() => expect(screen.getByTestId('permission')).toHaveTextContent('true'));
  return view;
}
// A real successor repository, under the same native-equivalent test lease.
// Its acknowledged writes replace the old tests' direct legacy-LS overwrites.
async function otherWriter() {
  const repository = createPlannerRepository();
  let releaseHold; let resolveReady; let rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const held = new Promise(resolve => { releaseHold = resolve; });
  let session; let revision; let wrapper; let sequence = 0;
  const request = navigator.locks.request(WORKSPACE_LOCK, { mode: 'exclusive' }, async () => {
    try {
      const result = await repository.acquire({ token: crypto.randomUUID() });
      expect(result.status).toBe('ready');
      session = result.session; revision = result.headRevision; wrapper = result.wrapper; resolveReady();
      await held;
    } catch (error) { rejectReady(error); throw error; }
  });
  await ready;
  return {
    repository,
    async save(change) {
      const state = structuredClone(wrapper.state); change(state); wrapper = { version: SCHEMA_VERSION, state };
      const result = await repository.commit({ session, sequence: ++sequence, expectedHeadRevision: revision, wrapper }); revision = result.revision;
    },
    async close() {
      repository.finishSync({ session, sequence, wrapper }); releaseHold(); await request; await repository.close();
    },
  };
}
async function corruptHead(repository) {
  const db = await repository.open();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('heads', 'readwrite'); const store = tx.objectStore('heads'); const request = store.get(DEFAULT_WORKSPACE);
    request.onsuccess = () => store.put({ ...request.result, wrapper: { version: 999, state: { future: true } } });
    tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
  });
}
function Probe({ taskId }) {
  const { state, stageTaskDraft, commitTaskDraft, dispatch, canEdit, canUndo, unsavedWorkspaces, getWorkspaceSnapshot } = usePlanner();
  return <>
    <output data-testid="canonical">{state.tasks[taskId]?.title}</output>
    <output data-testid="permission">{String(canEdit)}</output>
    <output data-testid="undo">{String(canUndo)}</output>
    <output data-testid="recovery">{unsavedWorkspaces.map(snapshot => snapshot.tasks[taskId]?.title).join(',')}</output>
    <button onClick={() => stageTaskDraft(taskId, 'title', 'Focused title')}>Stage</button>
    <button onClick={() => { stageTaskDraft(taskId, 'title', 'Immediate draft'); commitTaskDraft(taskId); window.dispatchEvent(new Event('pagehide')); }}>Commit and hide</button>
    <button onClick={() => dispatch({ type: 'UNDO' })}>Undo draft</button>
    <button onClick={() => dispatch({ type: 'REDO' })}>Redo draft</button>
    <button onClick={() => { stageTaskDraft(taskId, 'title', 'Old conflicting draft'); dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, title: 'New canonical text' } }); }}>Conflict</button>
    <button onClick={() => { const incoming = { ...state, tasks: { ...state.tasks, [taskId]: { ...state.tasks[taskId], title: 'Imported title' } } }; dispatch({ type: 'IMPORT_STATE', payload: incoming }); }}>Import</button>
    <button onClick={() => backup.downloadBackup(getWorkspaceSnapshot(), SCHEMA_VERSION)}>Export probe</button>
    <button disabled={!unsavedWorkspaces.length} onClick={() => backup.downloadBackup(unsavedWorkspaces[0], SCHEMA_VERSION)}>Export recovered draft</button>
  </>;
}

describe('focused task text persistence', () => {
  it('saves focused title/description without a blur and keeps one undo step per completed field edit', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: 'Open task: Draft acceptance task' }));
    const title = screen.getByLabelText('Task title'); await user.clear(title); await user.type(title, 'A long focused title edit');
    expect(title).toHaveFocus();
    await waitFor(async () => expect((await saved()).tasks[taskId].title).toBe('A long focused title edit'));
    expect(lastWorkspace().tasks[taskId].title).toBe('A long focused title edit');
    const description = screen.getByLabelText('Description'); await user.clear(description); await user.type(description, 'A focused description edit');
    expect(description).toHaveFocus();
    await waitFor(async () => expect((await saved()).tasks[taskId].description).toBe('A focused description edit'));
    await user.keyboard('{Escape}'); await user.keyboard('{Control>}z{/Control}');
    await user.click(screen.getByRole('button', { name: 'Open task: A long focused title edit' }));
    expect(screen.getByLabelText('Description')).toHaveValue('Original description'); expect(screen.getByLabelText('Task title')).toHaveValue('A long focused title edit');
    await user.keyboard('{Escape}'); await user.keyboard('{Control>}z{/Control}');
    expect(screen.getByRole('button', { name: 'Open task: Draft acceptance task' })).toBeInTheDocument();
  });
  it('captures the newest input synchronously before pagehide, with no debounce or React commit required', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await renderReady(<App />);
    await user.click(screen.getByRole('button', { name: 'Open task: Draft acceptance task' }));
    fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Immediate focused title' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Immediate focused description' } });
    fireEvent(window, new Event('pagehide'));
    expect(finalSnapshot().tasks[taskId]).toMatchObject({ title: 'Immediate focused title', description: 'Immediate focused description' });
    expect(screen.queryByLabelText('Task title')).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Export workspace backup' })).toBeInTheDocument();
    restore(); await waitFor(() => expect(screen.queryByRole('status', { name: 'Read-only workspace', exact: true })).not.toBeInTheDocument());
    expect((await saved()).tasks[taskId]).toMatchObject({ title: 'Immediate focused title', description: 'Immediate focused description' });
  });
  it('keeps the overlay across a grouped blur dispatch until React acknowledges it', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId);
    await user.click(screen.getByRole('button', { name: 'Commit and hide' })); expect(finalSnapshot().tasks[taskId].title).toBe('Immediate draft');
    restore(); await waitFor(() => expect(screen.getByTestId('permission')).toHaveTextContent('true'));
    expect((await saved()).tasks[taskId].title).toBe('Immediate draft');
  });
  it('does not add character history entries, and undo/redo never replay an invalidated overlay', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId);
    await user.click(screen.getByRole('button', { name: 'Stage' })); expect(screen.getByTestId('undo')).toHaveTextContent('false'); expect(screen.getByTestId('canonical')).toHaveTextContent('Draft acceptance task');
    await user.click(screen.getByRole('button', { name: 'Undo draft' })); expect(screen.getByTestId('canonical')).toHaveTextContent('Draft acceptance task');
    await user.click(screen.getByRole('button', { name: 'Redo draft' })); expect(screen.getByTestId('canonical')).toHaveTextContent('Focused title');
    fireEvent(window, new Event('pagehide')); expect(finalSnapshot().tasks[taskId].title).toBe('Focused title');
  });
  it('keeps imported content authoritative and undo restores the prior grouped draft', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId);
    await user.click(screen.getByRole('button', { name: 'Stage' })); await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByTestId('canonical')).toHaveTextContent('Imported title'); await user.click(screen.getByRole('button', { name: 'Undo draft' })); expect(screen.getByTestId('canonical')).toHaveTextContent('Focused title');
  });
  it('retains successful dirty-release text separately if a later owner saved a different title', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId); await user.click(screen.getByRole('button', { name: 'Stage' }));
    fireEvent(window, new Event('pagehide')); expect(finalSnapshot().tasks[taskId].title).toBe('Focused title');
    const other = await otherWriter(); await other.save(state => { state.tasks[taskId].title = 'Saved by the next owner'; }); await other.close();
    restore(); await waitFor(() => expect(screen.getByTestId('permission')).toHaveTextContent('true'));
    expect(screen.getByTestId('canonical')).toHaveTextContent('Saved by the next owner'); expect(screen.getByTestId('recovery')).toHaveTextContent('Focused title');
    fireEvent(window, new Event('pagehide')); expect((await saved()).tasks[taskId].title).toBe('Saved by the next owner');
  });
  it.each(['storage event', 'BFCache pageshow'])('exposes successful-release conflicts while another writer still owns the workspace via %s', async refresh => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId); await user.click(screen.getByRole('button', { name: 'Stage' })); fireEvent(window, new Event('pagehide'));
    const other = await otherWriter();
    if (refresh === 'storage event') { restore(); await waitFor(() => expect(screen.getByTestId('canonical')).toHaveTextContent('Focused title')); }
    await other.save(state => { state.tasks[taskId].title = 'Newer content while waiting'; });
    const writes = vi.spyOn(Storage.prototype, 'setItem');
    try {
      if (refresh === 'storage event') notice(); else restore();
      await waitFor(() => expect(screen.getByTestId('canonical')).toHaveTextContent('Newer content while waiting'));
      expect(screen.getByTestId('permission')).toHaveTextContent('false'); expect(screen.getByTestId('recovery')).toHaveTextContent('Focused title');
      await user.click(screen.getByRole('button', { name: 'Stage' })); expect((await saved()).tasks[taskId].title).toBe('Newer content while waiting'); expect(writes).not.toHaveBeenCalled();
    } finally { writes.mockRestore(); await act(async () => { await other.close(); }); }
    await waitFor(() => expect(screen.getByTestId('permission')).toHaveTextContent('true'));
    expect(screen.getByTestId('canonical')).toHaveTextContent('Newer content while waiting'); expect(screen.getByTestId('recovery')).toHaveTextContent('Focused title');
  });
  it.each(['unavailable', 'unreadable'])('keeps successful-release focused text exportable when reader restoration storage is %s', async failure => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId); await user.click(screen.getByRole('button', { name: 'Stage' })); fireEvent(window, new Event('pagehide'));
    const other = await otherWriter(); await other.save(state => { state.tasks[taskId].title = 'Newer data that cannot currently be read'; });
    if (failure === 'unreadable') await corruptHead(other.repository);
    const get = failure === 'unavailable' ? vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('Storage access denied'); }) : null;
    const writes = vi.spyOn(Storage.prototype, 'setItem'); const download = vi.spyOn(backup, 'downloadBackup').mockImplementation(() => {});
    try {
      restore(); await waitFor(() => expect(screen.getByTestId('recovery')).toHaveTextContent('Focused title'));
      expect(screen.getByTestId('permission')).toHaveTextContent('false'); expect(screen.getByTestId('canonical')).toHaveTextContent('Draft acceptance task');
      await user.click(screen.getByRole('button', { name: 'Export recovered draft' }));
      expect(download).toHaveBeenCalledWith(expect.objectContaining({ tasks: expect.objectContaining({ [taskId]: expect.objectContaining({ title: 'Focused title' }) }) }), SCHEMA_VERSION);
      expect(writes).not.toHaveBeenCalled();
    } finally { get?.mockRestore(); writes.mockRestore(); download.mockRestore(); await act(async () => { await other.close(); }); }
  });
  it('rejects stale staging after release and does not produce a conflict copy when saved text still matches', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId); await user.click(screen.getByRole('button', { name: 'Stage' })); fireEvent(window, new Event('pagehide'));
    await user.click(screen.getByRole('button', { name: 'Stage' })); restore(); await waitFor(() => expect(screen.getByTestId('permission')).toHaveTextContent('true'));
    expect(screen.getByTestId('canonical')).toHaveTextContent('Focused title'); expect(screen.getByTestId('recovery')).toBeEmptyDOMElement();
  });
  it('preserves a conflicting local draft separately and never saves it over newer canonical text', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await readyProbe(taskId); await user.click(screen.getByRole('button', { name: 'Conflict' }));
    expect(screen.getByTestId('canonical')).toHaveTextContent('New canonical text'); expect(screen.getByTestId('recovery')).toHaveTextContent('Old conflicting draft');
    fireEvent(window, new Event('pagehide')); expect(finalSnapshot().tasks[taskId].title).toBe('New canonical text');
  });
  it('offers failure export inside the task editor and includes the focused text', async () => {
    const user = userEvent.setup(); const { taskId } = seed(); await renderReady(<App />); await user.click(screen.getByRole('button', { name: 'Open task: Draft acceptance task' }));
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Quota'); }); const error = vi.spyOn(console, 'error').mockImplementation(() => {}); const download = vi.spyOn(backup, 'downloadBackup').mockImplementation(() => {});
    // Failed localStorage alone no longer means saving failed. Exercise an
    // actual canonical/checkpoint write failure as well as a denied exit bridge.
    const nativeTransaction = IDBDatabase.prototype.transaction;
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (...args) {
      const tx = nativeTransaction.apply(this, args);
      if (args[1] === 'readwrite') queueMicrotask(() => { try { tx.abort(); } catch {} });
      return tx;
    });
    try {
      fireEvent.change(screen.getByLabelText('Task title'), { target: { value: 'Unsaved focused title' } }); fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Unsaved focused description' } });
      const dialog = screen.getByRole('dialog', { name: 'Task: Draft acceptance task' }); await within(dialog).findByRole('alert');
      await user.click(within(dialog).getByRole('button', { name: 'Export current workspace' }));
      expect(download).toHaveBeenCalledWith(expect.objectContaining({ tasks: expect.objectContaining({ [taskId]: expect.objectContaining({ title: 'Unsaved focused title', description: 'Unsaved focused description' }) }) }), SCHEMA_VERSION);
      fireEvent(window, new Event('pagehide')); restore(); await waitFor(() => expect(screen.getByRole('button', { name: 'Export copy 1' })).toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: 'Export copy 1' }));
      expect(download).toHaveBeenLastCalledWith(expect.objectContaining({ tasks: expect.objectContaining({ [taskId]: expect.objectContaining({ title: 'Unsaved focused title', description: 'Unsaved focused description' }) }) }), SCHEMA_VERSION);
    } finally { transaction.mockRestore(); set.mockRestore(); error.mockRestore(); download.mockRestore(); }
  });
});
