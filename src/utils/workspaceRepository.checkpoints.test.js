import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createWorkspaceRepository, DEFAULT_WORKSPACE, finalJournalKey, MAX_RECOVERIES, MAX_ENDED_SESSIONS, MAX_RECOVERY_TOMBSTONES } from './workspaceRepository';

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
async function mutate(repository, stores, work) {
  const db = await repository.open();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    work(tx); tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
  });
}

describe('durable active checkpoints and bounded recovery', () => {
  it('starts no new IndexedDB work during lifecycle release and preserves its last completed checkpoint', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.checkpoint({ session: first.session, sequence: 1, wrapper: wrapper('Acknowledged checkpoint X') });
    const db = await a.open(); const transaction = vi.spyOn(db, 'transaction');
    h.storage.setItem = () => { throw new Error('optional exit bridge quota'); };
    const final = a.finishSync({ session: first.session, sequence: 2, wrapper: wrapper('Unacknowledged exit Y') });
    expect(transaction).not.toHaveBeenCalled();
    expect(final).toMatchObject({ ok: false, optional: true, pending: null });
    transaction.mockRestore(); const b = h.make();
    try {
      const next = await b.acquire({ token: 'B' });
      expect(next.status).toBe('ready'); expect(next.wrapper).toEqual(wrapper('Acknowledged checkpoint X'));
    } finally { await b.close(); }
  });

  it('aborts only unacknowledged in-flight work on release and cannot lose an earlier acknowledged checkpoint', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.checkpoint({ session: first.session, sequence: 1, wrapper: wrapper('Acknowledged checkpoint X') });
    const pending = a.checkpoint({ session: first.session, sequence: 2, wrapper: wrapper('Unacknowledged queued Y') });
    const outcome = pending.then(() => 'accepted', () => 'aborted');
    h.storage.setItem = () => { throw new Error('optional exit bridge quota'); };
    a.finishSync({ session: first.session, sequence: 3, wrapper: wrapper('Unacknowledged exit Z') });
    expect(await outcome).toBe('aborted');
    const b = h.make();
    try {
      const next = await b.acquire({ token: 'B' });
      expect(next.status).toBe('ready'); expect(next.wrapper).toEqual(wrapper('Acknowledged checkpoint X'));
      await expect(a.checkpoint({ session: first.session, sequence: 4, wrapper: wrapper('Late A') })).rejects.toThrow(/ended/i);
    } finally { await b.close(); }
  });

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

  it.each([
    { sequence: 2, wrapper: wrapper('Different bytes at the saved sequence') },
    { sequence: 3, wrapper: { version: 999, state: { title: 'Future checkpoint' } } },
    { sequence: -1, wrapper: wrapper('Invalid sequence') },
  ])('falls back to the acknowledged head and preserves an invalid checkpoint: %j', async bad => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.commit({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('Acknowledged X') });
    await mutate(a, ['sessions'], tx => {
      const store = tx.objectStore('sessions'); const request = store.get('A');
      request.onsuccess = () => store.put({ ...request.result, checkpoint: bad });
    });
    await a.close(); const b = h.make();
    try {
      const next = await b.acquire({ token: 'B' });
      expect(next.status).toBe('ready'); expect(next.wrapper).toEqual(wrapper('Acknowledged X'));
      expect((await b.exportStored()).recoveries.some(copy => copy.kind === 'invalid-checkpoint' && copy.raw === JSON.stringify(bad))).toBe(true);
    } finally { await b.close(); }
  });

  it('keeps equal-sequence localStorage content from replacing the canonical save', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.commit({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('Acknowledged X') });
    await a.close();
    h.storage.setItem(finalJournalKey(DEFAULT_WORKSPACE, 'A'), JSON.stringify({ protocol: 1, final: true, workspaceId: DEFAULT_WORKSPACE, token: 'A', generation: first.session.generation, baseRevision: first.session.baseRevision, sequence: 2, wrapper: wrapper('Equal sequence stale cache') }));
    const b = h.make();
    try { expect((await b.acquire({ token: 'B' })).wrapper).toEqual(wrapper('Acknowledged X')); }
    finally { await b.close(); }
  });

  it('falls back to the acknowledged head when newer exit edits cannot be journaled', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.commit({ session: first.session, sequence: 1, expectedHeadRevision: first.headRevision, wrapper: wrapper('Acknowledged X') });
    h.storage.setItem = () => { throw new Error('legacy data plus journal exceed localStorage quota'); };
    const final = a.finishSync({ session: first.session, sequence: 2, wrapper: wrapper('Unacknowledged final Y') });
    expect(final).toMatchObject({ ok: false, optional: true, pending: null });
    await expect(a.checkpoint({ session: first.session, sequence: 3, wrapper: wrapper('New call after release') })).rejects.toThrow(/ended/i);
    const b = h.make();
    try {
      const next = await b.acquire({ token: 'B' });
      expect(next.status).toBe('ready'); expect(next.wrapper).toEqual(wrapper('Acknowledged X'));
    } finally { await b.close(); }
  });

  it('rejects a checkpoint with stale generation or base revision without changing acknowledged data', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    for (const session of [{ ...first.session, generation: first.session.generation + 1 }, { ...first.session, baseRevision: 'wrong-base' }]) {
      await expect(a.checkpoint({ session, sequence: 1, wrapper: wrapper('Wrong owner') })).rejects.toThrow(/ownership/i);
    }
    expect((await a.read()).wrapper).toEqual(wrapper('Seed')); await a.close();
  });

  it('keeps raw journal bytes when archive request success is followed by transaction abort', async () => {
    const h = harness(); const a = h.make(); await a.acquire({ token: 'A' });
    const key = finalJournalKey(DEFAULT_WORKSPACE, 'unknown'); const raw = JSON.stringify({ workspaceId: DEFAULT_WORKSPACE, wrapper: wrapper('Unacknowledged archive X') });
    h.storage.setItem(key, raw); const db = await a.open(); const transaction = db.transaction.bind(db);
    const spy = vi.spyOn(db, 'transaction').mockImplementation((...args) => {
      const tx = transaction(...args); const objectStore = tx.objectStore.bind(tx);
      if (args[1] === 'readwrite') tx.objectStore = name => {
        const store = objectStore(name);
        if (name === 'recoveries') {
          const add = store.add.bind(store);
          store.add = value => { const request = add(value); request.addEventListener('success', () => tx.abort()); return request; };
        }
        return store;
      };
      return tx;
    });
    await expect(a.archiveJournal({ key, raw })).rejects.toThrow(); spy.mockRestore();
    expect(h.storage.getItem(key)).toBe(raw); expect((await a.exportStored()).recoveries).toHaveLength(0); await a.close();
  });

  it('does not remove a journal whose bytes changed before archive acknowledgement', async () => {
    const h = harness(); const a = h.make(); await a.acquire({ token: 'A' });
    const key = finalJournalKey(DEFAULT_WORKSPACE, 'unknown');
    const raw = JSON.stringify({ workspaceId: DEFAULT_WORKSPACE, wrapper: wrapper('First archived X') });
    const later = JSON.stringify({ workspaceId: DEFAULT_WORKSPACE, wrapper: wrapper('Later still unarchived Y') });
    h.storage.setItem(key, raw); const db = await a.open(); const transaction = db.transaction.bind(db);
    const spy = vi.spyOn(db, 'transaction').mockImplementation((...args) => {
      const tx = transaction(...args); const objectStore = tx.objectStore.bind(tx);
      if (args[1] === 'readwrite') tx.objectStore = name => {
        const store = objectStore(name);
        if (name === 'recoveries') {
          const add = store.add.bind(store);
          store.add = value => { const request = add(value); request.addEventListener('success', () => h.storage.setItem(key, later)); return request; };
        }
        return store;
      };
      return tx;
    });
    expect(await a.archiveJournal({ key, raw })).toBe(true); spy.mockRestore();
    expect(h.storage.getItem(key)).toBe(later);
    expect((await a.exportStored()).recoveries.some(copy => copy.raw === raw)).toBe(true); await a.close();
  });

  it('bounds prior sessions and recovery records without removing the active checkpoint or another workspace', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await mutate(a, ['sessions', 'recoveries'], tx => {
      for (let index = 0; index < MAX_ENDED_SESSIONS + 10; index++) tx.objectStore('sessions').put({ id: `ended-${index}`, token: `ended-${index}`, workspaceId: DEFAULT_WORKSPACE, generation: index, baseRevision: 'old', savedSequence: 1, status: 'sealed', checkpoint: { sequence: 1, wrapper: wrapper('Large duplicate payload') }, journalRaw: 'old raw bytes' });
      for (let index = 0; index < MAX_RECOVERIES + 5; index++) tx.objectStore('recoveries').put({ id: `copy-${index}`, workspaceId: DEFAULT_WORKSPACE, ordinal: index, wrapper: wrapper(`Older recovery ${index}`) });
      for (let index = 0; index < MAX_RECOVERY_TOMBSTONES + 5; index++) tx.objectStore('recoveries').put({ id: `dismissed-${index}`, workspaceId: DEFAULT_WORKSPACE, ordinal: 100 + index, dismissed: true, sourceKey: `older-key-${index}` });
      tx.objectStore('sessions').put({ id: 'foreign-ended', workspaceId: 'other-workspace', generation: 1, status: 'sealed', checkpoint: { sequence: 1, wrapper: wrapper('Foreign copy') } });
    });
    await a.close(); const b = h.make();
    try {
      await b.acquire({ token: 'B' }); const stored = await b.exportStored();
      expect(stored.sessions.filter(value => value.status !== 'open')).toHaveLength(MAX_ENDED_SESSIONS);
      expect(stored.sessions.filter(value => value.status === 'open')).toHaveLength(1);
      expect(stored.sessions.find(value => value.token === 'B').checkpoint.wrapper).toEqual(first.wrapper);
      expect(stored.sessions.filter(value => value.status !== 'open').every(value => !('checkpoint' in value) && !('journalRaw' in value))).toBe(true);
      expect(stored.recoveries.filter(value => !value.dismissed)).toHaveLength(MAX_RECOVERIES);
      expect(stored.recoveries.filter(value => value.dismissed)).toHaveLength(MAX_RECOVERY_TOMBSTONES);
      expect((await h.make({ workspaceId: 'other-workspace' }).exportStored()).sessions[0].checkpoint).toBeDefined();
    } finally { await b.close(); }
  });

  it('keeps repeated unclean session takeovers bounded with no localStorage journals required', async () => {
    const h = harness();
    for (let index = 0; index < MAX_ENDED_SESSIONS + 5; index++) {
      const repo = h.make(); const acquired = await repo.acquire({ token: `writer-${index}` });
      await repo.checkpoint({ session: acquired.session, sequence: 1, wrapper: wrapper(`Newest ${index}`) });
      await repo.close();
    }
    const last = h.make();
    try {
      const acquired = await last.acquire({ token: 'last' }); expect(acquired.wrapper).toEqual(wrapper(`Newest ${MAX_ENDED_SESSIONS + 4}`));
      const stored = await last.exportStored();
      expect(stored.sessions.filter(value => value.status !== 'open')).toHaveLength(MAX_ENDED_SESSIONS);
      expect(stored.recoveries).toHaveLength(0); expect(stored.journals).toHaveLength(0);
    } finally { await last.close(); }
  });

  it('retains the durable focused checkpoint as a separate copy on explicit reset, while identical head copies stay hidden', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.checkpoint({ session: first.session, sequence: 1, wrapper: wrapper('Before reset focused X') });
    await a.reset(); const opened = await a.acquire({ token: 'B' });
    expect(opened.wrapper).toEqual(wrapper('Seed'));
    expect(opened.recoveries.some(copy => copy.wrapper?.state.title === 'Before reset focused X')).toBe(true);
    expect(opened.recoveries.some(copy => copy.wrapper?.state.title === 'Seed')).toBe(false); await a.close();
  });
});
