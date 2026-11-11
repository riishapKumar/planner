// IndexedDB is the canonical authority. Web Locks serialize UI ownership;
// an OPEN durable session prevents a successor from treating a stale cache as
// a clean handoff. The unique final journal is only a synchronous exit bridge.
export const WORKSPACE_DATABASE = 'planner-workspaces';
export const WORKSPACE_STORE_VERSION = 1;
export const DEFAULT_WORKSPACE = 'local-default';
export const LEGACY_WORKSPACE_KEY = 'planner_v1';
export const JOURNAL_PREFIX = 'planner_final_v1:';
export const WORKSPACE_NOTICE = 'planner_workspace_notice_v1';
const id = () => globalThis.crypto.randomUUID();
const storageDefault = () => { try { return globalThis.localStorage; } catch { return null; } };
export const finalJournalKey = (workspaceId, token) => `${JOURNAL_PREFIX}${encodeURIComponent(workspaceId)}:${token}`;
const failure = message => new Error(message);
const validHead = (head, workspaceId) => head?.id === workspaceId && typeof head.revision === 'string' && head.revision.length > 0 && Number.isSafeInteger(head.generation) && head.generation >= 0 && head.generation <= Number.MAX_SAFE_INTEGER && (head.session === null || (typeof head.session === 'string' && head.session.length > 0));
const validSession = (session, head, workspaceId) => session?.id === head.session && session.token === head.session && session.workspaceId === workspaceId && session.generation === head.generation && typeof session.baseRevision === 'string' && session.baseRevision.length > 0 && Number.isSafeInteger(session.savedSequence) && session.savedSequence >= 0 && session.status === 'open';

export function createWorkspaceRepository({
  indexedDB = globalThis.indexedDB,
  storage: providedStorage,
  workspaceId = DEFAULT_WORKSPACE,
  parseWrapper,
  seedWrapper,
  onUnavailable = () => {},
} = {}) {
  // Merely constructing a waiting reader must not touch its legacy cache.
  const storage = providedStorage === undefined ? new Proxy({}, { get: (_target, key) => {
    const actual = storageDefault();
    if (!actual) throw failure('Browser recovery storage is unavailable.');
    const value = actual[key]; return typeof value === 'function' ? value.bind(actual) : value;
  } }) : providedStorage;
  let connection;
  let opening;
  let openingEpoch = 0;
  let unpublishedSession = null;
  const transactions = new Set();
  const finalWritten = new Set();
  const operations = new Set();
  const track = promise => { operations.add(promise); promise.then(() => operations.delete(promise), () => operations.delete(promise)); return promise; };

  const journalRead = (token, hint) => {
    const key = finalJournalKey(workspaceId, token);
    if (hint?.key === key) return { key, raw: hint.raw, error: null };
    try { return { key, raw: storage?.getItem(key) ?? null, error: null }; }
    catch (error) { return { key, raw: null, error }; }
  };
  const decode = wrapper => {
    try { return parseWrapper(wrapper); } catch { return null; }
  };
  const parseJournal = (raw, session) => {
    try {
      const value = JSON.parse(raw);
      if (value.protocol !== 1 || value.workspaceId !== workspaceId || value.token !== session.token || value.generation !== session.generation || value.baseRevision !== session.baseRevision || !Number.isSafeInteger(value.sequence) || value.sequence < session.savedSequence || value.final !== true) return null;
      const wrapper = decode(value.wrapper);
      return wrapper ? { ...value, wrapper } : null;
    } catch { return null; }
  };

  const open = () => {
    if (connection) return Promise.resolve(connection);
    if (opening) return opening;
    if (!indexedDB?.open) return Promise.reject(failure('Transactional browser storage is unavailable. Export your data and use a supported browser.'));
    const epoch = ++openingEpoch;
    const requestPromise = new Promise((resolve, reject) => {
      let settled = false;
      const request = indexedDB.open(WORKSPACE_DATABASE, WORKSPACE_STORE_VERSION);
      request.onupgradeneeded = () => {
        for (const name of ['heads', 'sessions', 'recoveries']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'id' });
      };
      request.onblocked = () => {
        settled = true;
        reject(failure('Another tab is blocking the storage upgrade. Close older Planner tabs and reload.'));
      };
      request.onerror = () => { settled = true; reject(request.error || failure('Could not open transactional browser storage.')); };
      request.onsuccess = () => {
        if (settled || epoch !== openingEpoch) { request.result.close(); reject(failure('Storage opening was cancelled.')); return; }
        connection = request.result;
        const opened = connection;
        connection.onversionchange = () => {
          opened.close();
          if (connection === opened) { connection = null; opening = null; onUnavailable('Another tab upgraded browser storage. Reload this tab before editing.'); }
        };
        connection.onclose = () => { if (connection === opened) { connection = null; opening = null; } };
        resolve(connection);
      };
    });
    const attempt = requestPromise.catch(error => { if (opening === attempt) opening = null; throw error; });
    opening = attempt;
    return attempt;
  };

  const transaction = async (mode, work) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      let result;
      let reason;
      let tx;
      try { tx = db.transaction(['heads', 'sessions', 'recoveries'], mode, mode === 'readwrite' ? { durability: 'strict' } : undefined); }
      catch (error) { reject(error); return; }
      transactions.add(tx);
      const abort = error => { reason = error; try { tx.abort(); } catch { reject(error); } };
      const guard = callback => event => { try { callback(event); } catch (error) { abort(error); } };
      tx.oncomplete = () => {
        transactions.delete(tx);
        if (result?.session?.token && unpublishedSession?.session.token === result.session.token) {
          unpublishedSession.committed = true;
          if (unpublishedSession.cancelled) finishSync(unpublishedSession);
        }
        resolve(result);
      };
      tx.onabort = () => { transactions.delete(tx); if (result?.session?.token === unpublishedSession?.session.token) unpublishedSession = null; reject(reason || tx.error || failure('The storage transaction was aborted.')); };
      tx.onerror = () => {}; // onabort reports the transaction, not request success.
      try { work(Object.fromEntries(['heads', 'sessions', 'recoveries'].map(name => [name, tx.objectStore(name)])), value => { result = value; }, guard, abort); }
      catch (error) { abort(error); }
    });
  };

  const archive = (store, values) => {
    const request = store.getAll();
    request.onsuccess = () => {
      if (request.result.some(copy => copy.workspaceId === workspaceId && copy.kind === values.kind && copy.raw === values.raw && JSON.stringify(copy.wrapper) === JSON.stringify(values.wrapper) && JSON.stringify(copy.session) === JSON.stringify(values.session))) return;
      store.add({ id: id(), workspaceId, createdAt: new Date().toISOString(), ...values });
    };
  };
  const notices = revision => { try { storage?.setItem(WORKSPACE_NOTICE, JSON.stringify({ workspaceId, revision, nonce: id() })); } catch {} };
  const listRecoveries = () => transaction('readonly', (stores, done, guard) => {
    const request = stores.recoveries.getAll();
    request.onsuccess = guard(() => done(request.result.filter(value => value.workspaceId === workspaceId)));
  });
  const read = async () => {
    const head = await transaction('readonly', (stores, done, guard) => {
      const request = stores.heads.get(workspaceId);
      request.onsuccess = guard(() => done(request.result || null));
    });
    if (!head) return { status: 'empty', wrapper: null, recoveries: await listRecoveries() };
    await sweepJournals();
    const wrapper = validHead(head, workspaceId) ? decode(head.wrapper) : null;
    return { status: wrapper ? 'ready' : 'recovery', wrapper, headRevision: head.revision, generation: head.generation, session: head.session, raw: wrapper ? null : JSON.stringify(head.wrapper), recoveries: await listRecoveries() };
  };

  const acquire = async ({ token = id(), isCurrent = () => true, journalHint, allowLegacyInitialization = true } = {}) => {
    let consumed;
    let observedHead = false;
    const result = await transaction('readwrite', (stores, done, guard, abort) => {
      const request = stores.heads.get(workspaceId);
      request.onsuccess = guard(() => {
        if (!isCurrent()) { abort(failure('Workspace acquisition was cancelled.')); return; }
        let head = request.result;
        observedHead = !!head;
        const begin = () => {
          if (!isCurrent()) { abort(failure('Workspace acquisition was cancelled.')); return; }
          if (head.generation >= Number.MAX_SAFE_INTEGER) { done({ status: 'recovery', wrapper: head.wrapper, reason: 'Workspace generation is exhausted. Export recovery data before resetting.' }); return; }
          const session = { id: token, token, workspaceId, generation: head.generation + 1, baseRevision: head.revision, savedSequence: 0, status: 'open' };
          head = { ...head, generation: session.generation, session: token };
          unpublishedSession = { session, sequence: 0, wrapper: head.wrapper, committed: false, cancelled: false };
          stores.sessions.add(session);
          stores.heads.put(head);
          done({ status: 'ready', wrapper: head.wrapper, headRevision: head.revision, session });
        };
        if (!head) {
          if (!allowLegacyInitialization) { done({ status: 'recovery', reason: 'An older Planner tab was editing before storage could be upgraded. Close all older Planner tabs, then reload this tab before upgrading.' }); return; }
          let raw;
          try { if (!storage) throw failure('Legacy browser storage is unavailable.'); raw = workspaceId === DEFAULT_WORKSPACE ? storage.getItem(LEGACY_WORKSPACE_KEY) : null; }
          catch (error) { done({ status: 'unavailable', reason: 'Could not read existing browser data. Nothing has been initialized or replaced.', error }); return; }
          const orphans = [];
          try {
            for (let index = 0; index < storage.length; index++) {
              const key = storage.key(index);
              if (key?.startsWith(`${JOURNAL_PREFIX}${encodeURIComponent(workspaceId)}:`)) orphans.push({ key, raw: storage.getItem(key) });
            }
          } catch { done({ status: 'unavailable', reason: 'Existing recovery journals cannot be inspected. Nothing has been initialized.' }); return; }
          if (orphans.length) {
            for (const copy of orphans) archive(stores.recoveries, { kind: 'orphan-journal', ...copy, reason: 'Recovery journal exists without a canonical workspace. Explicit recovery is required.' });
            if (raw !== null) archive(stores.recoveries, { kind: 'legacy-source', raw, reason: 'Legacy bytes retained with orphan recovery journals.' });
            done({ status: 'recovery', raw, reason: 'Recovery journals exist but transactional workspace records are missing. Export stored recovery data before resetting.' });
            return;
          }
          let wrapper;
          if (raw !== null) {
            archive(stores.recoveries, { kind: 'legacy-source', raw, reason: 'Original localStorage bytes retained before migration.' });
            try { wrapper = decode(JSON.parse(raw)); } catch { wrapper = null; }
            if (!wrapper) { done({ status: 'recovery', raw, reason: 'Existing data is unreadable or from a newer version. Export it before resetting.' }); return; }
          } else wrapper = seedWrapper();
          head = { id: workspaceId, wrapper, revision: id(), generation: 0, session: null };
          begin();
          return;
        }
        const wrapper = validHead(head, workspaceId) ? decode(head.wrapper) : null;
        if (!wrapper) { done({ status: 'recovery', raw: JSON.stringify(head.wrapper), reason: 'The canonical workspace is unreadable or from a newer version.' }); return; }
        head = { ...head, wrapper };
        if (head.generation >= Number.MAX_SAFE_INTEGER) { done({ status: 'recovery', wrapper: head.wrapper, reason: 'Workspace generation is exhausted. Export recovery data before resetting.' }); return; }
        if (!head.session) { begin(); return; }
        const previousRequest = stores.sessions.get(head.session);
        previousRequest.onsuccess = guard(() => {
          const previous = previousRequest.result;
          if (!validSession(previous, head, workspaceId)) { done({ status: 'recovery', wrapper: head.wrapper, reason: 'Workspace ownership records need recovery. Reload or export before resetting.' }); return; }
          const journal = journalRead(previous.token, journalHint);
          const final = journal.raw === null ? null : parseJournal(journal.raw, previous);
          if (!final) {
            done({ status: 'predecessor-pending', wrapper: head.wrapper, headRevision: head.revision, predecessor: previous, journalRaw: journal.raw, journalKey: journal.key, reason: journal.error ? 'The previous tab’s final edits cannot be read. Reload or explicitly recover the last saved workspace.' : journal.raw === null ? 'The previous tab has not confirmed its final edits. Editing is paused to protect them.' : 'The previous tab’s final edits are invalid or from a newer version. Export recovery data before continuing.' });
            return;
          }
          // Final journal bytes are immutable for this session. Ingest and
          // claim the next session in the SAME transaction; no cache witness
          // or freezable pagehide promise is needed after this acknowledgement.
          head = { ...head, wrapper: final.wrapper, revision: id(), session: null };
          stores.sessions.put({ ...previous, status: 'sealed', finalSequence: final.sequence, resolvedRevision: head.revision });
          consumed = journal;
          begin();
        });
      });
    });
    if (consumed) { try { storage?.removeItem(consumed.key); } catch {} }
    if (observedHead || result.status === 'ready') await sweepJournals();
    const recoveries = await listRecoveries();
    if (result.status === 'ready' && !isCurrent()) {
      // Cancellation after native transaction completion must not leave an
      // invisible open session. An immutable no-edit final checkpoint is safe.
      finishSync({ session: result.session, sequence: 0, wrapper: result.wrapper });
      throw failure('Workspace acquisition was cancelled.');
    }
    if (result.status === 'ready') unpublishedSession = null;
    return { ...result, recoveries };
  };

  const commit = async ({ session, sequence, expectedHeadRevision, wrapper }) => {
    if (!session || finalWritten.has(session.token)) throw failure('This writer session has already ended.');
    const canonical = decode(wrapper);
    if (!canonical || !Number.isSafeInteger(sequence) || sequence < 0) throw failure('Invalid workspace commit.');
    const result = await transaction('readwrite', (stores, done, guard, abort) => {
      const request = stores.heads.get(workspaceId);
      request.onsuccess = guard(() => {
        const head = request.result;
        if (finalWritten.has(session.token) || !validHead(head, workspaceId) || head.session !== session.token || head.generation !== session.generation || head.revision !== expectedHeadRevision) { abort(failure('Workspace ownership or revision changed. Your edits remain available for export.')); return; }
        const previousRequest = stores.sessions.get(session.token);
        previousRequest.onsuccess = guard(() => {
          const current = previousRequest.result;
          if (!validSession(current, head, workspaceId) || sequence < current.savedSequence) { abort(failure('An older workspace commit was rejected.')); return; }
          const revision = id();
          stores.heads.put({ ...head, wrapper: canonical, revision });
          stores.sessions.put({ ...current, savedSequence: sequence });
          done({ ok: true, revision, sequence });
        });
      });
    });
    notices(result.revision);
    return result;
  };

  const checkpointSync = ({ session, sequence, wrapper }) => {
    if (!session || finalWritten.has(session.token)) return { ok: false, reason: 'This writer session has already ended.' };
    const key = finalJournalKey(workspaceId, session.token);
    const raw = JSON.stringify({ protocol: 1, final: false, workspaceId, token: session.token, generation: session.generation, baseRevision: session.baseRevision, sequence, wrapper });
    try { if (!storage) throw failure('Synchronous recovery storage is unavailable.'); storage.setItem(key, raw); return { ok: true, key, raw }; }
    catch (error) { return { ok: false, key, raw, error, reason: 'The current exit checkpoint could not be saved. Export your workspace before leaving.' }; }
  };

  const finishSync = ({ session, sequence, wrapper }) => {
    if (!session || finalWritten.has(session.token)) return { ok: false, reason: 'This writer session has already ended.' };
    finalWritten.add(session.token);
    const key = finalJournalKey(workspaceId, session.token);
    const raw = JSON.stringify({ protocol: 1, final: true, workspaceId, token: session.token, generation: session.generation, baseRevision: session.baseRevision, sequence, wrapper });
    let result;
    try { if (!storage) throw failure('Synchronous recovery storage is unavailable.'); storage.setItem(key, raw); result = { ok: true, key, raw }; }
    catch (error) { result = { ok: false, key, raw, error, reason: 'Final edits could not be journaled. Export the in-memory workspace before leaving.' }; }
    // Never depend on async work finishing after pagehide. The next owner
    // consumes the final journal or stays blocked behind the durable fence.
    unpublishedSession = null;
    close();
    return result;
  };

  const resolveInterrupted = async ({ predecessor, journalHint } = {}) => {
    const result = await transaction('readwrite', (stores, done, guard, abort) => {
      const request = stores.heads.get(workspaceId);
      request.onsuccess = guard(() => {
        const head = request.result;
        if (!head || head.session !== predecessor.token || head.generation !== predecessor.generation) { abort(failure('The pending workspace changed. Reload before recovering.')); return; }
        const journal = journalRead(predecessor.token, journalHint);
        archive(stores.recoveries, { kind: 'interrupted-session', reason: 'Explicitly resumed the last durable workspace before final edits could be confirmed.', wrapper: head.wrapper, raw: journal.raw, session: predecessor });
        stores.sessions.put({ ...predecessor, status: 'interrupted', journalRaw: journal.raw });
        stores.heads.put({ ...head, session: null });
        done({ ok: true });
      });
    });
    notices(id());
    return result;
  };

  const archiveJournal = async ({ key, raw }) => {
    if (!key?.startsWith(`${JOURNAL_PREFIX}${encodeURIComponent(workspaceId)}:`) || raw === null) return false;
    const token = key.slice(key.lastIndexOf(':') + 1);
    return transaction('readwrite', (stores, done, guard) => {
      const request = stores.sessions.get(token);
      request.onsuccess = guard(() => {
        const session = request.result;
        if (session?.status === 'sealed' || session?.journalRaw === raw) { done(false); return; }
        if (!session) {
          let parsed; try { parsed = JSON.parse(raw); } catch { parsed = null; }
          archive(stores.recoveries, { kind: 'unknown-journal', raw, wrapper: parsed?.workspaceId === workspaceId ? decode(parsed.wrapper) : null, reason: 'Journal has no matching session record. Retained without replay.' });
          done(true); return;
        }
        if (session.status !== 'interrupted') { done(false); return; }
        const final = parseJournal(raw, session);
        archive(stores.recoveries, { kind: 'late-final-journal', reason: 'Final edits arrived after explicit recovery. They were retained separately and never replayed over the current workspace.', raw, wrapper: final?.wrapper || null, session });
        stores.sessions.put({ ...session, journalRaw: raw });
        done(true);
      });
    });
  };

  // Storage events are notifications, not a durable delivery guarantee. A final
  // checkpoint may outlive both documents and arrive after explicit recovery.
  // Sweep only AFTER a canonical head is known to exist; never prime a waiting
  // client's legacy cache or use absent keys as a clean initial workspace.
  const sweepJournals = async () => {
    const copies = [];
    try {
      const prefix = JOURNAL_PREFIX + encodeURIComponent(workspaceId) + ':';
      for (let index = 0; index < (storage?.length || 0); index++) {
        const key = storage.key(index);
        if (key?.startsWith(prefix)) copies.push({ key, raw: storage.getItem(key) });
      }
    } catch { return; } // Retain raw bytes; canonical IDB reads remain available.
    for (const copy of copies) await archiveJournal(copy);
  };

  const archiveLegacy = raw => transaction('readwrite', (stores, done) => {
    if (raw !== null) archive(stores.recoveries, { kind: 'legacy-change', reason: 'An older Planner tab changed legacy storage after migration. It cannot replace the transactional workspace.', raw });
    done(true);
  });

  const reset = async () => {
    const journalCopies = [];
    try {
      if (!storage) throw failure('Recovery storage is unavailable.');
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index);
        if (key?.startsWith(`${JOURNAL_PREFIX}${encodeURIComponent(workspaceId)}:`)) journalCopies.push({ key, raw: storage.getItem(key) });
      }
      const legacy = workspaceId === DEFAULT_WORKSPACE ? storage.getItem(LEGACY_WORKSPACE_KEY) : null;
      if (legacy !== null) journalCopies.push({ key: LEGACY_WORKSPACE_KEY, raw: legacy });
    } catch { throw failure('Could not preserve stored recovery bytes. Nothing has been reset.'); }
    const result = await transaction('readwrite', (stores, done, guard) => {
      const request = stores.heads.get(workspaceId);
      request.onsuccess = guard(() => {
        const previous = request.result;
        if (previous) archive(stores.recoveries, { kind: 'reset-head', head: previous, wrapper: previous.wrapper, session: previous.session, reason: 'Workspace retained before explicit reset.' });
        for (const copy of journalCopies) archive(stores.recoveries, { kind: 'reset-raw', ...copy, reason: 'Raw bytes retained before explicit reset.' });
        if (previous?.session) {
          const sessionRequest = stores.sessions.get(previous.session);
          sessionRequest.onsuccess = guard(() => { if (sessionRequest.result) stores.sessions.put({ ...sessionRequest.result, status: 'interrupted', reset: true }); });
        }
        const wrapper = seedWrapper();
        const head = { id: workspaceId, wrapper, revision: id(), generation: Number.isSafeInteger(previous?.generation) && previous.generation >= 0 && previous.generation < Number.MAX_SAFE_INTEGER - 1 ? previous.generation + 1 : 1, session: null };
        stores.heads.put(head);
        done({ ok: true, wrapper, revision: head.revision });
      });
    });
    notices(result.revision);
    return result;
  };

  const exportStored = () => transaction('readonly', (stores, done, guard) => {
    const bundle = { protocol: 1, workspaceId, head: null, sessions: [], recoveries: [], journals: [], legacyRaw: null, rawStorageError: null };
    for (const name of ['heads', 'sessions', 'recoveries']) {
      const request = name === 'heads' ? stores.heads.get(workspaceId) : stores[name].getAll();
      request.onsuccess = guard(() => { if (name === 'heads') bundle.head = request.result || null; else bundle[name] = request.result.filter(value => value.workspaceId === workspaceId); });
    }
    try {
      bundle.legacyRaw = workspaceId === DEFAULT_WORKSPACE ? storage?.getItem(LEGACY_WORKSPACE_KEY) ?? null : null;
      for (let index = 0; index < (storage?.length || 0); index++) {
        const key = storage.key(index); if (key?.startsWith(`${JOURNAL_PREFIX}${encodeURIComponent(workspaceId)}:`)) bundle.journals.push({ key, raw: storage.getItem(key) });
      }
    } catch (error) { bundle.rawStorageError = String(error); }
    done(bundle);
  });

  function close() {
    ++openingEpoch;
    if (unpublishedSession) {
      const pending = unpublishedSession;
      if (!pending.committed) { pending.cancelled = true; }
      else {
      unpublishedSession = null;
      // Even if a begin transaction committed immediately before cancellation,
      // a successor can consume this exact no-edit final snapshot.
      if (!finalWritten.has(pending.session.token)) finishSync(pending);
      }
    }
    for (const tx of transactions) { try { tx.abort(); } catch {} }
    transactions.clear();
    connection?.close(); connection = null; opening = null;
    return Promise.allSettled(Array.from(operations));
  }

  return { open: (...args) => track(open(...args)), acquire: (...args) => track(acquire(...args)), read: (...args) => track(read(...args)), commit: (...args) => track(commit(...args)), checkpointSync, finishSync, resolveInterrupted: (...args) => track(resolveInterrupted(...args)), archiveJournal: (...args) => track(archiveJournal(...args)), archiveLegacy: (...args) => track(archiveLegacy(...args)), reset: (...args) => track(reset(...args)), exportStored: (...args) => track(exportStored(...args)), close, whenIdle: () => Promise.allSettled(Array.from(operations)), finalJournalKey: token => finalJournalKey(workspaceId, token) };
}
