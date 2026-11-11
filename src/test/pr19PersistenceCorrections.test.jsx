import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../App';
import { PlannerProvider, createPlannerRepository, usePlanner } from '../context/PlannerContext';
import { generateSeedData } from '../utils/seed';
import { readStoredWorkspace } from './workspaceStorage';
import * as backup from '../utils/backup';

let planner;
function Probe() {
  const value = usePlanner();
  useEffect(() => { planner = value; }, [value]);
  return null;
}
const mount = () => render(<PlannerProvider><Probe /></PlannerProvider>);
const editable = () => waitFor(() => expect(planner.canEdit).toBe(true));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function seedCopies() {
  const generated = generateSeedData();
  localStorage.setItem('planner_v1', JSON.stringify({ version: 5, state: { ...generated.state, currentPlanId: generated.firstPlanId } }));
  const repository = createPlannerRepository();
  const loaded = await repository.acquire({ token: 'copy-fixture' });
  const taskId = Object.keys(loaded.wrapper.state.tasks)[0];
  const earlier = { ...loaded.wrapper, state: { ...loaded.wrapper.state, tasks: { ...loaded.wrapper.state.tasks, [taskId]: { ...loaded.wrapper.state.tasks[taskId], title: 'An earlier saved title' } } } };
  const finished = repository.finishSync({ session: loaded.session, sequence: 0, wrapper: loaded.wrapper });
  await finished.pending;
  await repository.whenIdle();
  const db = await repository.open();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction('recoveries', 'readwrite');
    const recoveries = transaction.objectStore('recoveries');
    for (const [id, wrapper] of [['same-as-current', loaded.wrapper], ['earlier-a', earlier], ['earlier-b', earlier]]) {
      recoveries.put({ id, workspaceId: 'local-default', kind: 'interrupted-session', createdAt: new Date().toISOString(), wrapper });
    }
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
  await repository.close();
  return { taskId, current: loaded.wrapper.state };
}

describe('PR 19 persistence review corrections', () => {
  it('suppresses current copies, groups duplicates and durably dismisses every source of the earlier copy', async () => {
    const { taskId, current } = await seedCopies();
    const first = mount();
    await editable();
    expect(planner.state.tasks[taskId].title).toBe(current.tasks[taskId].title);
    expect(planner.saveFailed).toBe(false);
    expect(planner.recoveryCopies).toHaveLength(1);
    expect(planner.recoveryCopies[0].snapshot.tasks[taskId].title).toBe('An earlier saved title');
    expect(planner.recoveryCopies[0].sourceIds.sort()).toEqual(['earlier-a', 'earlier-b']);
    await act(async () => { expect(await planner.dismissRecoveryCopy(planner.recoveryCopies[0].id)).toBe(true); });
    expect(planner.recoveryCopies).toHaveLength(0);
    first.unmount();
    mount();
    await editable();
    expect(planner.recoveryCopies).toHaveLength(0);
    expect(planner.saveFailed).toBe(false);
    expect((await readStoredWorkspace()).state.tasks[taskId].title).toBe(current.tasks[taskId].title);
  });

  it('finalizes a focused draft on hidden, tolerates the following pagehide, and resumes automatically on visible and reload', async () => {
    const view = mount();
    await editable();
    const taskId = Object.keys(planner.state.tasks)[0];
    let visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    act(() => {
      planner.stageTaskDraft(taskId, 'title', 'Saved when this tab became hidden');
      visibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pagehide'));
    });
    await waitFor(() => expect(planner.canEdit).toBe(false));
    act(() => { visibility = 'visible'; document.dispatchEvent(new Event('visibilitychange')); });
    await editable();
    expect(planner.state.tasks[taskId].title).toBe('Saved when this tab became hidden');
    expect(planner.recoveryCopies).toHaveLength(0);
    expect(planner.saveFailed).toBe(false);
    view.unmount();
    mount();
    await editable();
    expect(planner.state.tasks[taskId].title).toBe('Saved when this tab became hidden');
    expect((await readStoredWorkspace()).state.tasks[taskId].title).toBe('Saved when this tab became hidden');
  });

  it('immediately hides an imported current copy while retaining a different unreadable copy', async () => {
    const { taskId, current } = await seedCopies();
    const repository = createPlannerRepository();
    const db = await repository.open();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('recoveries', 'readwrite');
      transaction.objectStore('recoveries').put({ id: 'unreadable-copy', workspaceId: 'local-default', kind: 'unknown-journal', raw: '{original unreadable bytes', createdAt: new Date().toISOString() });
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
    await repository.close();
    const view = mount();
    await editable();
    expect(planner.recoveryCopies).toHaveLength(2);
    const earlier = planner.recoveryCopies.find(copy => copy.snapshot);
    act(() => planner.dispatch({ type: 'IMPORT_STATE', payload: earlier.snapshot }));
    await waitFor(() => expect(planner.recoveryCopies).toHaveLength(1));
    expect(planner.recoveryCopies[0].raw).toBe('{original unreadable bytes');
    await waitFor(async () => expect((await readStoredWorkspace()).state.tasks[taskId].title).toBe('An earlier saved title'));
    view.unmount();
    mount();
    await editable();
    expect(planner.recoveryCopies).toHaveLength(2);
    expect(planner.recoveryCopies.find(copy => copy.raw)?.raw).toBe('{original unreadable bytes');
    expect(planner.recoveryCopies.filter(copy => copy.snapshot).map(copy => copy.snapshot.tasks[taskId].title)).toEqual([current.tasks[taskId].title]);
  });

  it('retains a read-only raw export when coordination and randomUUID are unavailable', async () => {
    const generated = generateSeedData();
    const raw = JSON.stringify({ version: 5, state: generated.state });
    localStorage.setItem('planner_v1', raw);
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const download = vi.spyOn(backup, 'downloadRawBackup').mockImplementation(() => {});
    render(<App />);
    await waitFor(() => expect(screen.getByRole('status', { name: 'Read-only workspace', exact: true })).toHaveTextContent(/read-only/i));
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export legacy raw data', exact: true }));
    expect(download).toHaveBeenCalledWith(raw);
  });

  it('resets into a fresh editable session and keeps dismissed reset copies gone after reload', async () => {
    const view = mount();
    await editable();
    const before = Object.keys(planner.state.tasks);
    await act(async () => { expect(await planner.resetWorkspace()).toBe(true); });
    await editable();
    expect(Object.keys(planner.state.tasks)).not.toEqual(before);
    expect(planner.saveFailed).toBe(false);
    for (const copy of planner.recoveryCopies) {
      await act(async () => { expect(await planner.dismissRecoveryCopy(copy.id)).toBe(true); });
    }
    expect(planner.recoveryCopies).toHaveLength(0);
    const after = Object.keys(planner.state.tasks);
    view.unmount();
    mount();
    await editable();
    expect(Object.keys(planner.state.tasks)).toEqual(after);
    expect(planner.recoveryCopies).toHaveLength(0);
    expect(planner.saveFailed).toBe(false);
  });
});
