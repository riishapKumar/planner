import { describe, expect, it } from 'vitest';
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
  const make = options => createWorkspaceRepository({
    indexedDB, storage,
    parseWrapper: value => value?.version === 6 && typeof value.state?.title === 'string' ? value : null,
    seedWrapper: () => wrapper('Seed'), ...options,
  });
  return { indexedDB, entries, storage, make };
}

describe('workspace repository lifecycle and independent workspace boundaries', () => {
  it('does not manufacture an orphan final journal after initial transaction rollback', async () => {
    const h = harness(); const repository = h.make();
    const db = await repository.open(); const nativeTransaction = db.transaction.bind(db);
    let armed = true;
    db.transaction = (...args) => {
      const tx = nativeTransaction(...args); const objectStore = tx.objectStore.bind(tx);
      if (armed && args[1] === 'readwrite') {
        armed = false;
        tx.objectStore = name => {
          const store = objectStore(name);
          if (name === 'heads') {
            const put = store.put.bind(store);
            store.put = value => {
              const request = put(value);
              request.addEventListener('success', () => tx.abort());
              return request;
            };
          }
          return store;
        };
      }
      return tx;
    };
    await expect(repository.acquire({ token: 'aborted-A' })).rejects.toThrow();
    await repository.close();
    expect(h.storage.getItem(finalJournalKey(DEFAULT_WORKSPACE, 'aborted-A'))).toBeNull();
    const successor = h.make();
    try { expect((await successor.acquire({ token: 'B' })).status).toBe('ready'); }
    finally { await successor.close(); }
  });

  it('keeps a committed but cancelled no-edit acquisition consumable by the next owner', async () => {
    const h = harness(); const repository = h.make(); let current = true;
    const db = await repository.open(); const nativeTransaction = db.transaction.bind(db);
    db.transaction = (...args) => {
      const tx = nativeTransaction(...args);
      if (args[1] === 'readwrite') tx.addEventListener('complete', () => { current = false; });
      return tx;
    };
    await expect(repository.acquire({ token: 'A', isCurrent: () => current })).rejects.toThrow(/cancelled/i);
    expect(h.storage.getItem(finalJournalKey(DEFAULT_WORKSPACE, 'A'))).not.toBeNull();
    const successor = h.make();
    try {
      const next = await successor.acquire({ token: 'B' });
      expect(next.status).toBe('ready');
      expect(next.wrapper).toEqual(wrapper('Seed'));
    } finally { await repository.close(); await successor.close(); }
  });

  it('rejects a locally ended owner before anyone else consumes its immutable final journal', async () => {
    const h = harness(); const first = h.make();
    const acquired = await first.acquire({ token: 'A' });
    const final = first.finishSync({ session: acquired.session, sequence: 1, wrapper: wrapper('Final X') });
    await expect(first.commit({ session: acquired.session, sequence: 2, expectedHeadRevision: acquired.headRevision, wrapper: wrapper('Forbidden late Y') })).rejects.toThrow();
    expect(h.storage.getItem(final.key)).toBe(final.raw);
    const successor = h.make();
    try {
      const next = await successor.acquire({ token: 'B' });
      expect(next.status).toBe('ready');
      expect(next.wrapper).toEqual(wrapper('Final X'));
      expect((await successor.read()).wrapper).toEqual(wrapper('Final X'));
    } finally { await first.close(); await successor.close(); }
  });

  it.each(['existing connection', 'after transaction creation', 'while reopening'])('safely finishes or rejects a pre-release commit %s', async timing => {
    const h = harness(); const first = h.make();
    const acquired = await first.acquire({ token: 'A' });
    let transactionCreated;
    if (timing === 'after transaction creation') {
      let signalCreated;
      transactionCreated = new Promise(resolve => { signalCreated = resolve; });
      const db = await first.open(); const nativeTransaction = db.transaction.bind(db);
      db.transaction = (...args) => {
        const tx = nativeTransaction(...args);
        if (args[1] === 'readwrite') signalCreated();
        return tx;
      };
    }
    if (timing === 'while reopening') await first.close();
    const pending = first.commit({ session: acquired.session, sequence: 2, expectedHeadRevision: acquired.headRevision, wrapper: wrapper('Queued Y') });
    const outcome = pending.then(() => 'accepted', () => 'rejected');
    if (transactionCreated) await transactionCreated;
    const final = first.finishSync({ session: acquired.session, sequence: 3, wrapper: wrapper('Final X') });
    // Created IDB transactions can complete before the successor's fence.
    // Calls still waiting for an open must not create new work after release.
    expect(await outcome).toBe(timing === 'while reopening' ? 'rejected' : 'accepted');
    await expect(first.commit({ session: acquired.session, sequence: 4, expectedHeadRevision: acquired.headRevision, wrapper: wrapper('Post-release Y') })).rejects.toThrow(/ended/i);
    expect(h.storage.getItem(final.key)).toBe(final.raw);
    const successor = h.make();
    try {
      const next = await successor.acquire({ token: 'B' });
      expect(next.status).toBe('ready');
      expect(next.wrapper).toEqual(wrapper('Final X'));
    } finally { await first.close(); await successor.close(); }
  });

  it('does not treat an unrelated workspace final journal as an orphan of a newly opened workspace', async () => {
    const h = harness(); const first = h.make({ workspaceId: 'workspace-A' });
    const acquired = await first.acquire({ token: 'A' });
    first.finishSync({ session: acquired.session, sequence: 0, wrapper: acquired.wrapper });
    const unrelated = h.make({ workspaceId: 'workspace-B' });
    try {
      const next = await unrelated.acquire({ token: 'B' });
      expect(next.status).toBe('ready');
      expect(next.wrapper).toEqual(wrapper('Seed'));
    } finally { await unrelated.close(); }
  });

  it('exports only journals from the requested workspace', async () => {
    const h = harness(); const first = h.make({ workspaceId: 'workspace-A' });
    const acquired = await first.acquire({ token: 'A' });
    const final = first.finishSync({ session: acquired.session, sequence: 1, wrapper: wrapper('A private draft') });
    const other = h.make({ workspaceId: 'workspace-B' });
    try {
      await other.acquire({ token: 'B' });
      const exported = await other.exportStored();
      expect(exported.workspaceId).toBe('workspace-B');
      expect(exported.journals.some(journal => journal.key === final.key)).toBe(false);
      expect(h.storage.getItem(final.key)).toBe(final.raw);
    } finally { await other.close(); }
  });

  it.each(['broken', Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1])('explicit reset creates usable metadata from generation %s', async generation => {
    const h = harness(); const repository = h.make(); const db = await repository.open();
    const corrupt = { id: DEFAULT_WORKSPACE, wrapper: wrapper('Before explicit reset'), revision: 'old-revision', generation, session: null };
    await new Promise((resolve, reject) => {
      const tx = db.transaction('heads', 'readwrite');
      tx.objectStore('heads').put(corrupt);
      tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
    });
    await repository.reset();
    try {
      const next = await repository.acquire({ token: 'B' });
      expect(next.status).toBe('ready');
      expect(Number.isSafeInteger(next.session.generation)).toBe(true);
      expect((await repository.read()).status).toBe('ready');
      const saved = await repository.commit({ session: next.session, sequence: 1, expectedHeadRevision: next.headRevision, wrapper: wrapper('After reset') });
      expect(saved.ok).toBe(true);
      expect((await repository.read()).wrapper).toEqual(wrapper('After reset'));
    } finally { await repository.close(); }
  });

  it('an earlier cancelled open cannot cancel the newer opening shared by later callers', async () => {
    const h = harness(); let openCount = 0; let finishSecond; let signalSecond;
    const secondNativeSuccess = new Promise(resolve => { signalSecond = resolve; });
    // Delay delivery of one genuine native success event, rather than sleeping
    // or replacing transaction behavior. It models messages arriving separately.
    const indexedDB = { open: (...args) => {
      const request = h.indexedDB.open(...args); const ordinal = ++openCount;
      return new Proxy(request, {
        get(target, key) { const value = Reflect.get(target, key, target); return typeof value === 'function' ? value.bind(target) : value; },
        set(target, key, value) {
          if (ordinal === 2 && key === 'onsuccess') target.onsuccess = event => { finishSecond = () => value(event); signalSecond(); };
          else Reflect.set(target, key, value, target);
          return true;
        },
      });
    } };
    const repository = h.make({ indexedDB });
    const first = repository.open();
    void repository.close();
    const second = repository.open(); void second.catch(() => {});
    await expect(first).rejects.toThrow(/cancelled/);
    await secondNativeSuccess;
    const third = repository.open();
    finishSecond();
    const results = await Promise.allSettled([second, third]);
    try {
      expect(openCount).toBe(2);
      expect(results.map(result => result.status)).toEqual(['fulfilled', 'fulfilled']);
      expect(results[0].value).toBe(results[1].value);
    } finally { await repository.close(); }
  });

  it('keeps the last safe generation readable and committable without discarding its final journal at exhaustion', async () => {
    const h = harness(); const first = h.make(); const db = await first.open();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('heads', 'readwrite');
      tx.objectStore('heads').put({ id: DEFAULT_WORKSPACE, wrapper: wrapper('Seed'), revision: 'near-exhaustion', generation: Number.MAX_SAFE_INTEGER - 1, session: null });
      tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
    });
    const acquired = await first.acquire({ token: 'A' });
    expect(acquired.status).toBe('ready');
    expect(acquired.session.generation).toBe(Number.MAX_SAFE_INTEGER);
    expect((await first.read()).status).toBe('ready');
    await first.commit({ session: acquired.session, sequence: 1, expectedHeadRevision: acquired.headRevision, wrapper: wrapper('Acknowledged Y') });
    const final = first.finishSync({ session: acquired.session, sequence: 2, wrapper: wrapper('Final X') });
    const successor = h.make();
    try {
      expect((await successor.acquire({ token: 'B' })).status).toBe('recovery');
      const stored = await successor.exportStored();
      const finalDurable = stored.head?.wrapper?.state.title === 'Final X'
        || stored.recoveries.some(copy => copy.wrapper?.state.title === 'Final X')
        || stored.journals.some(journal => journal.key === final.key && journal.raw === final.raw);
      expect(finalDurable).toBe(true);
    } finally { await successor.close(); }
  });
});
