import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createWorkspaceRepository, DEFAULT_WORKSPACE, finalJournalKey } from './workspaceRepository';

const wrapper = title => ({ version: 6, state: { title } });
function harness() {
  const indexedDB = new IDBFactory();
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: key => entries.delete(key),
    key: index => [...entries.keys()][index] ?? null,
    get length() { return entries.size; },
  };
  const make = options => createWorkspaceRepository({ indexedDB, storage,
    parseWrapper: value => value?.version === 6 && typeof value.state?.title === 'string' ? value : null,
    seedWrapper: () => wrapper('Seed'), ...options,
  });
  return { indexedDB, entries, storage, make };
}

describe('durable active checkpoints and bounded recovery', () => {
  it('automatically reopens the acknowledged head after a no-edit renderer exit without any lifecycle journal', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.commit({ session: first.session, sequence: 1, expectedHeadRevision: first.headRevision, wrapper: wrapper('Acknowledged X') });
    await a.close(); // No pagehide/finishSync: the native lock has been released by the dead document.
    h.storage.setItem = () => { throw new Error('localStorage quota'); };
    const b = h.make();
    try {
      const next = await b.acquire({ token: 'B' });
      expect(next.status).toBe('ready');
      expect(next.wrapper).toEqual(wrapper('Acknowledged X'));
      expect((await b.read()).wrapper).toEqual(wrapper('Acknowledged X'));
    } finally { await b.close(); }
  });

  it('never lets a stale localStorage final replace a newer acknowledged IndexedDB save', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    const saved = await a.commit({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('New IDB X') });
    const key = finalJournalKey(DEFAULT_WORKSPACE, 'A');
    h.storage.setItem(key, JSON.stringify({ protocol: 1, final: true, workspaceId: DEFAULT_WORKSPACE, token: 'A', generation: first.session.generation, baseRevision: first.session.baseRevision, sequence: 1, wrapper: wrapper('Stale cache OLD') }));
    await a.close(); const b = h.make();
    try {
      const next = await b.acquire({ token: 'B' });
      expect(next.status).toBe('ready'); expect(next.wrapper).toEqual(wrapper('New IDB X'));
      expect((await b.read()).wrapper).toEqual(wrapper('New IDB X'));
      expect(saved.sequence).toBe(2);
      await expect(a.commit({ session: first.session, sequence: 3, expectedHeadRevision: saved.revision, wrapper: wrapper('Forbidden stale writer') })).rejects.toThrow(/ownership|ended/i);
    } finally { await a.close(); await b.close(); }
  });

  it('restores a newer durable focused checkpoint after a renderer dies while the canonical head is older', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    const ack = await a.checkpoint({ session: first.session, sequence: 1, expectedHeadRevision: first.headRevision, wrapper: wrapper('Focused checkpoint X') });
    expect(ack).toMatchObject({ ok: true, sequence: 1 });
    expect((await a.read()).wrapper).toEqual(wrapper('Seed'));
    await a.close(); const b = h.make({ storage: { ...h.storage, getItem: () => null } });
    try {
      const next = await b.acquire({ token: 'B' });
      expect(next.status).toBe('ready'); expect(next.wrapper).toEqual(wrapper('Focused checkpoint X'));
      expect((await b.read()).wrapper).toEqual(wrapper('Focused checkpoint X'));
    } finally { await b.close(); }
  });

  it('acknowledges a durable checkpoint only on transaction completion and retains the prior one after abort', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.checkpoint({ session: first.session, sequence: 1, expectedHeadRevision: first.headRevision, wrapper: wrapper('Previous checkpoint') });
    const db = await a.open(); const transaction = db.transaction.bind(db);
    const spy = vi.spyOn(db, 'transaction').mockImplementation((...args) => {
      const tx = transaction(...args); const objectStore = tx.objectStore.bind(tx);
      if (args[1] === 'readwrite') tx.objectStore = name => {
        const store = objectStore(name);
        if (name === 'sessions') {
          const put = store.put.bind(store);
          store.put = value => { const request = put(value); request.addEventListener('success', () => tx.abort()); return request; };
        }
        return store;
      };
      return tx;
    });
    await expect(a.checkpoint({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('Aborted checkpoint') })).rejects.toThrow();
    spy.mockRestore(); await a.close(); const b = h.make();
    try { expect((await b.acquire({ token: 'B' })).wrapper).toEqual(wrapper('Previous checkpoint')); }
    finally { await b.close(); }
  });

  it('rejects decreasing checkpoints and preserves a newer checkpoint when an older canonical save completes', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.checkpoint({ session: first.session, sequence: 3, expectedHeadRevision: first.headRevision, wrapper: wrapper('Newest focused text') });
    await expect(a.checkpoint({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('Old queued text') })).rejects.toThrow(/older|sequence/i);
    const saved = await a.commit({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('Captured earlier canonical save') });
    // Checkpoints do not mutate the head and remain valid across a concurrent
    // canonical save's revision change while the same session still owns it.
    await a.checkpoint({ session: first.session, sequence: 4, expectedHeadRevision: first.headRevision, wrapper: wrapper('Newest text after concurrent save') });
    await a.close(); const b = h.make();
    try {
      const next = await b.acquire({ token: 'B' }); expect(next.wrapper).toEqual(wrapper('Newest text after concurrent save'));
      await expect(a.checkpoint({ session: first.session, sequence: 5, expectedHeadRevision: saved.revision, wrapper: wrapper('Dead A') })).rejects.toThrow(/ownership|ended/i);
    } finally { await a.close(); await b.close(); }
  });

  it('removes archived journals only after durable acknowledgement and persists explicit dismissal across reload', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    const key = finalJournalKey(DEFAULT_WORKSPACE, 'unknown');
    const raw = JSON.stringify({ protocol: 1, final: true, workspaceId: DEFAULT_WORKSPACE, token: 'unknown', sequence: 1, wrapper: wrapper('Recovery X') });
    h.storage.setItem(key, raw);
    expect(await a.archiveJournal({ key, raw })).toBe(true);
    expect(h.storage.getItem(key)).toBeNull();
    const copy = (await a.read()).recoveries.find(value => value.wrapper?.state.title === 'Recovery X');
    expect(copy).toBeDefined(); await a.dismissRecovery(copy.id);
    await a.close(); const b = h.make();
    try {
      await b.acquire({ token: 'B' });
      expect((await b.read()).recoveries.some(value => value.id === copy.id)).toBe(false);
      // A late duplicate event/cache observation must not resurrect a dismissed copy.
      await b.archiveJournal({ key, raw });
      expect((await b.read()).recoveries.some(value => value.wrapper?.state.title === 'Recovery X')).toBe(false);
    } finally { await b.close(); }
    expect(first.wrapper).toEqual(wrapper('Seed'));
  });
});
