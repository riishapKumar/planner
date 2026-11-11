import { describe, it, expect, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';
import { createWorkspaceRepository, finalJournalKey, DEFAULT_WORKSPACE } from './workspaceRepository';

// jsdom lacks structuredClone; this is only the test implementation boundary.
if (!globalThis.structuredClone) globalThis.structuredClone = value => deserialize(serialize(value));
const wrapper = title => ({ version: 6, state: { title } });
function harness() {
  const indexedDB = new IDBFactory();
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: key => entries.delete(key),
    key: index => Array.from(entries.keys())[index] ?? null,
    get length() { return entries.size; },
  };
  const make = extra => createWorkspaceRepository({ indexedDB, storage, parseWrapper: value => value?.version === 6 && value.state && typeof value.state.title === 'string' ? value : null, seedWrapper: () => wrapper('Seed'), ...extra });
  return { indexedDB, storage, entries, make };
}

describe('transactional workspace authority and handoff fence', () => {
  it('reads legacy bytes only during first initialization and preserves their exact original form', async () => {
    const h = harness(); const get = vi.spyOn(h.storage, 'getItem');
    h.storage.setItem('planner_v1', JSON.stringify(wrapper('Old preview')));
    const repo = h.make(); await repo.open(); await repo.read();
    expect(get).not.toHaveBeenCalled();
    const original = JSON.stringify(wrapper('Fresh under lock')); h.storage.setItem('planner_v1', original);
    const first = await repo.acquire({ token: 'A' });
    expect(first.wrapper.state.title).toBe('Fresh under lock');
    expect(first.recoveries.some(copy => copy.raw === original)).toBe(false); // Identical current copy is not a warning.
    expect((await repo.exportStored()).recoveries.some(copy => copy.raw === original)).toBe(true);
    expect(h.storage.getItem('planner_v1')).toBe(original);
    repo.finishSync({ session: first.session, sequence: 0, wrapper: first.wrapper });
  });

  it('opens B from the durable predecessor checkpoint even when its localStorage cache missed the final journal', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    await a.checkpoint({ session: first.session, sequence: 1, wrapper: wrapper('A focused final') });
    const final = a.finishSync({ session: first.session, sequence: 1, wrapper: wrapper('A focused final') });
    const b = h.make({ storage: { ...h.storage, getItem: key => key === final.key ? null : h.storage.getItem(key) } });
    const opened = await b.acquire({ token: 'B' });
    expect(opened.status).toBe('ready');
    expect(opened.wrapper.state.title).toBe('A focused final');
    await expect(a.commit({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('A stale overwrite') })).rejects.toThrow(/ownership|ended/i);
    b.finishSync({ session: opened.session, sequence: 0, wrapper: opened.wrapper });
    const c = h.make(); const recovered = await c.acquire({ token: 'C' });
    expect(recovered.status).toBe('ready');
    expect(recovered.wrapper.state.title).toBe('A focused final');
    c.finishSync({ session: recovered.session, sequence: 0, wrapper: recovered.wrapper });
  });

  it('accepts exact final event bytes rather than a stale getItem and consumes them atomically', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    const checkpoint = a.checkpointSync({ session: first.session, sequence: 1, wrapper: wrapper('A focused final') });
    const b = h.make(); expect((await b.read()).wrapper.state.title).toBe('Seed');
    await a.close(); // Simulate no durable final checkpoint; exercise the optional exact-byte bridge itself.
    const final = a.finishSync({ session: first.session, sequence: 1, wrapper: wrapper('A focused final') });
    const stale = h.make({ storage: { ...h.storage, getItem: key => key === final.key ? checkpoint.raw : h.storage.getItem(key) } });
    const next = await stale.acquire({ token: 'B', journalHint: { key: final.key, raw: final.raw } });
    expect(next.status).toBe('ready'); expect(next.wrapper.state.title).toBe('A focused final');
    const reader = await b.read(); expect(reader.wrapper.state.title).toBe('A focused final'); expect(reader.session).toBe('B');
    await expect(a.commit({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('Late A overwrite') })).rejects.toThrow(/ownership|ended/i);
    stale.finishSync({ session: next.session, sequence: 0, wrapper: next.wrapper }); b.close(); a.close();
  });

  it('waits for transaction complete and rejects request-success followed by abort', async () => {
    const h = harness(); const repo = h.make(); const first = await repo.acquire({ token: 'A' });
    const db = await repo.open(); const native = db.transaction.bind(db);
    const spy = vi.spyOn(db, 'transaction').mockImplementation((...args) => {
      const tx = native(...args); const objectStore = tx.objectStore.bind(tx);
      if (args[1] === 'readwrite') vi.spyOn(tx, 'objectStore').mockImplementation(name => {
        const store = objectStore(name);
        if (name === 'heads') {
          const put = store.put.bind(store);
          store.put = value => { const request = put(value); request.addEventListener('success', () => tx.abort()); return request; };
        }
        return store;
      });
      return tx;
    });
    await expect(repo.commit({ session: first.session, sequence: 1, expectedHeadRevision: first.headRevision, wrapper: wrapper('Must not save') })).rejects.toThrow();
    spy.mockRestore();
    expect((await repo.read()).wrapper.state.title).toBe('Seed');
    repo.finishSync({ session: first.session, sequence: 0, wrapper: first.wrapper });
  });

  it('archives interrupted and late final content before resuming; late data never replaces current head', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    const pending = a.checkpointSync({ session: first.session, sequence: 1, wrapper: wrapper('A checkpoint') }); a.close();
    const b = h.make();
    await b.resolveInterrupted({ predecessor: first.session });
    const next = await b.acquire({ token: 'B' });
    const saved = await b.commit({ session: next.session, sequence: 1, expectedHeadRevision: next.headRevision, wrapper: wrapper('B current') });
    const lateRaw = JSON.stringify({ ...JSON.parse(pending.raw), final: true, sequence: 2, wrapper: wrapper('A later final') });
    expect(await b.archiveJournal({ key: pending.key, raw: lateRaw })).toBe(true);
    const read = await b.read(); expect(read.wrapper.state.title).toBe('B current');
    expect(read.recoveries.some(copy => copy.kind === 'interrupted-session' && copy.raw === pending.raw)).toBe(true);
    expect(read.recoveries.some(copy => copy.wrapper?.state.title === 'A later final')).toBe(true);
    b.finishSync({ session: next.session, sequence: 1, wrapper: wrapper('B current') }); expect(saved.ok).toBe(true);
  });

  it.each(['{broken', JSON.stringify({ version: 999, state: { title: 'Future' } })])('never seeds over unreadable/future legacy data: %s', async raw => {
    const h = harness(); h.storage.setItem('planner_v1', raw); const repo = h.make();
    const result = await repo.acquire({ token: 'A' }); expect(result.status).toBe('recovery');
    expect((await repo.read()).status).toBe('empty'); expect(h.storage.getItem('planner_v1')).toBe(raw);
    repo.close();
  });

  it('never falls back to a later legacy mirror once canonical IDB exists', async () => {
    const h = harness(); h.storage.setItem('planner_v1', JSON.stringify(wrapper('Initial')));
    const repo = h.make(); const first = await repo.acquire({ token: 'A' }); repo.finishSync({ session: first.session, sequence: 0, wrapper: first.wrapper });
    h.storage.setItem('planner_v1', JSON.stringify(wrapper('Old client overwrite')));
    const next = await h.make().acquire({ token: 'B' }); expect(next.wrapper.state.title).toBe('Initial');
  });

  it('reports optional journal failure without blocking a working durable checkpoint', async () => {
    const h = harness(); const repo = h.make(); const first = await repo.acquire({ token: 'A' });
    await repo.checkpoint({ session: first.session, sequence: 1, wrapper: wrapper('New text') });
    h.storage.setItem = () => { throw new Error('quota'); };
    expect(repo.checkpointSync({ session: first.session, sequence: 1, wrapper: wrapper('New text') }).ok).toBe(false);
    const final = repo.finishSync({ session: first.session, sequence: 1, wrapper: wrapper('New text') });
    expect(final.ok).toBe(false); expect(final.optional).toBe(true); expect(final.pending).toBeNull();
    const next = await h.make().acquire({ token: 'B' });
    expect(next.status).toBe('ready'); expect(next.wrapper.state.title).toBe('New text');
  });

  it('reset archives all visible head/journal/raw content and cannot resurrect an old generation', async () => {
    const h = harness(); const repo = h.make(); const first = await repo.acquire({ token: 'A' });
    const pending = repo.checkpointSync({ session: first.session, sequence: 1, wrapper: wrapper('Old generation') });
    await repo.reset(); const next = await repo.acquire({ token: 'B' }); expect(next.wrapper.state.title).toBe('Seed');
    const late = JSON.stringify({ ...JSON.parse(pending.raw), final: true });
    await repo.archiveJournal({ key: pending.key, raw: late });
    expect((await repo.read()).wrapper.state.title).toBe('Seed');
    expect((await repo.read()).recoveries.some(copy => copy.raw === pending.raw)).toBe(true);
    repo.finishSync({ session: next.session, sequence: 0, wrapper: next.wrapper });
  });

  it('rejects cancelled acquisition before initialization', async () => {
    const h = harness(); const repo = h.make();
    await expect(repo.acquire({ token: 'A', isCurrent: () => false })).rejects.toThrow(/cancelled/i);
    expect((await repo.read()).status).toBe('empty'); repo.close();
  });

  it('seals a committed but unpublished cancelled session with an exact no-edit final journal', async () => {
    const h = harness(); const repo = h.make(); let checks = 0;
    await expect(repo.acquire({ token: 'A', isCurrent: () => ++checks <= 2 })).rejects.toThrow(/cancelled/i);
    expect(h.storage.getItem(finalJournalKey(DEFAULT_WORKSPACE, 'A'))).not.toBeNull();
    const next = await h.make().acquire({ token: 'B' }); expect(next.status).toBe('ready'); expect(next.wrapper.state.title).toBe('Seed');
  });
  it('blocks same-workspace orphan journals, while keeping other workspaces isolated', async () => {
    const h = harness(); const key = finalJournalKey(DEFAULT_WORKSPACE, 'lost-session'); h.storage.setItem(key, '{unknown final bytes');
    const blocked = await h.make().acquire({ token: 'A' }); expect(blocked.status).toBe('recovery');
    expect(blocked.recoveries.some(copy => copy.raw === '{unknown final bytes')).toBe(true);
    const other = h.make({ workspaceId: 'other-workspace' }); const started = await other.acquire({ token: 'B' });
    expect(started.status).toBe('ready'); expect((await other.exportStored()).journals).toEqual([]);
    other.finishSync({ session: started.session, sequence: 0, wrapper: started.wrapper });
  });

  it.each(['broken', Number.MAX_SAFE_INTEGER])('blocks malformed/exhausted head generation %s and preserves original metadata through reset', async generation => {
    const h = harness(); const repo = h.make(); const db = await repo.open();
    await new Promise((resolve, reject) => { const tx = db.transaction('heads', 'readwrite'); tx.objectStore('heads').put({ id: DEFAULT_WORKSPACE, wrapper: wrapper('Original'), revision: 'head', generation, session: null }); tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
    expect((await repo.acquire({ token: 'A' })).status).toBe('recovery');
    await repo.reset(); const fixed = await repo.acquire({ token: 'B' }); expect(fixed.status).toBe('ready');
    expect((await repo.exportStored()).recoveries.some(copy => copy.head?.generation === generation)).toBe(true);
    repo.finishSync({ session: fixed.session, sequence: 0, wrapper: fixed.wrapper });
  });

  it('refuses unsafe mixed-version initialization after waiting on an owner without a durable head', async () => {
    const h = harness(); const raw = JSON.stringify(wrapper('Legacy bytes')); h.storage.setItem('planner_v1', raw);
    const repo = h.make(); const get = vi.spyOn(h.storage, 'getItem');
    const result = await repo.acquire({ token: 'B', allowLegacyInitialization: false });
    expect(result.status).toBe('recovery'); expect(result.reason).toMatch(/older Planner tabs/i); expect(get).not.toHaveBeenCalled();
    expect((await repo.read()).wrapper).toBeNull(); expect(h.storage.getItem('planner_v1')).toBe(raw); repo.close();
  });

  it('stores validated canonical output rather than the unrepaired commit argument', async () => {
    const h = harness(); const repo = h.make({ parseWrapper: value => value?.version === 6 && typeof value.state?.title === 'string' ? wrapper(value.state.title.trim()) : null });
    const first = await repo.acquire({ token: 'A' });
    await repo.commit({ session: first.session, sequence: 1, expectedHeadRevision: first.headRevision, wrapper: wrapper('  Trimmed canonical  ') });
    expect((await repo.read()).wrapper.state.title).toBe('Trimmed canonical'); repo.close();
  });

  it('cannot commit an ended session even before another client acquires', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    a.finishSync({ session: first.session, sequence: 1, wrapper: wrapper('Final X') });
    await expect(a.commit({ session: first.session, sequence: 2, expectedHeadRevision: first.headRevision, wrapper: wrapper('Late Y') })).rejects.toThrow(/ended/i);
    const b = h.make(); const next = await b.acquire({ token: 'B' }); expect(next.wrapper.state.title).toBe('Final X'); b.close();
  });

  it.each(['startup', 'reader refresh'])('discovers an unseen interrupted final journal during %s without replaying it over the current head', async surface => {
    const h = harness(); const a = h.make(); const initial = await a.acquire({ token: 'A' });
    await a.close(); // Exit bridge exists but was never acknowledged in IDB.
    const finalA = a.finishSync({ session: initial.session, sequence: 1, wrapper: wrapper('A unseen final X') });
    const b = h.make({ storage: { ...h.storage, getItem: key => key === finalA.key ? null : h.storage.getItem(key) } });
    const openedB = await b.acquire({ token: 'B' }); expect(openedB.status).toBe('ready'); expect(openedB.wrapper.state.title).toBe('Seed');
    await b.commit({ session: openedB.session, sequence: 1, expectedHeadRevision: openedB.headRevision, wrapper: wrapper('B saved Y') });
    b.finishSync({ session: openedB.session, sequence: 1, wrapper: wrapper('B saved Y') });
    let cacheMiss = surface === 'reader refresh';
    const c = h.make({ storage: { ...h.storage, getItem: key => cacheMiss && key === finalA.key ? null : h.storage.getItem(key) } });
    const openedC = await c.acquire({ token: 'C' });
    expect(openedC.status).toBe('ready'); expect(openedC.wrapper.state.title).toBe('B saved Y');
    expect(openedC.recoveries.some(copy => copy.wrapper?.state.title === 'A unseen final X')).toBe(surface === 'startup');
    cacheMiss = false;
    const read = await c.read(); expect(read.wrapper.state.title).toBe('B saved Y');
    expect(read.recoveries.filter(copy => copy.wrapper?.state.title === 'A unseen final X')).toHaveLength(1);
    expect(h.storage.getItem(finalA.key)).toBeNull(); // Removed only after its separate archive commits.
    c.finishSync({ session: openedC.session, sequence: 0, wrapper: openedC.wrapper });
  });

  it('sweeps unknown same-workspace journals as recovery only and ignores sealed covered sessions and other workspaces', async () => {
    const h = harness(); const a = h.make(); const first = await a.acquire({ token: 'A' });
    const final = a.finishSync({ session: first.session, sequence: 1, wrapper: wrapper('A covered final') });
    const b = h.make(); const current = await b.acquire({ token: 'B' });
    h.storage.setItem(final.key, final.raw); // A stale cache can still show covered data.
    const unknown = { ...JSON.parse(final.raw), token: 'unknown', wrapper: wrapper('Unknown recoverable X') };
    h.storage.setItem(finalJournalKey(DEFAULT_WORKSPACE, 'unknown'), JSON.stringify(unknown));
    h.storage.setItem(finalJournalKey('other-workspace', 'foreign'), JSON.stringify({ ...unknown, workspaceId: 'other-workspace', wrapper: wrapper('Foreign private data') }));
    const read = await b.read();
    expect(read.wrapper.state.title).toBe('A covered final');
    expect(read.recoveries.filter(copy => copy.wrapper?.state.title === 'Unknown recoverable X')).toHaveLength(1);
    expect(read.recoveries.some(copy => copy.wrapper?.state.title === 'A covered final')).toBe(false);
    expect(read.recoveries.some(copy => copy.raw?.includes('Foreign private data'))).toBe(false);
    expect((await b.read()).recoveries.filter(copy => copy.wrapper?.state.title === 'Unknown recoverable X')).toHaveLength(1);
    b.finishSync({ session: current.session, sequence: 0, wrapper: current.wrapper });
  });

});
