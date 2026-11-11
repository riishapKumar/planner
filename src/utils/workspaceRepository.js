// IndexedDB is the canonical authority. Web Locks serialize UI ownership;
// durable checkpoints and the canonical head are read in the same transaction
// that claims the next session. The unique journal is an optional exit bridge.
import { createWorkspaceToken } from './workspaceToken';
export const WORKSPACE_DATABASE = 'planner-workspaces';
export const WORKSPACE_STORE_VERSION = 1;
export const DEFAULT_WORKSPACE = 'local-default';
export const LEGACY_WORKSPACE_KEY = 'planner_v1';
export const JOURNAL_PREFIX = 'planner_final_v1:';
export const WORKSPACE_NOTICE = 'planner_workspace_notice_v1';
export const MAX_RECOVERIES = 10;
export const MAX_ENDED_SESSIONS = 20;
export const MAX_RECOVERY_TOMBSTONES = 100;
const id = createWorkspaceToken;
const storageDefault = () => { try { return globalThis.localStorage; } catch { return null; } };
export const finalJournalKey = (workspaceId, token) => `${JOURNAL_PREFIX}${encodeURIComponent(workspaceId)}:${token}`;
const failure = message => new Error(message);
const validHead = (head, workspaceId) => head?.id === workspaceId && typeof head.revision === 'string' && head.revision.length > 0 && Number.isSafeInteger(head.generation) && head.generation >= 0 && head.generation <= Number.MAX_SAFE_INTEGER && (head.session === null || (typeof head.session === 'string' && head.session.length > 0));
const validSession = (session, head, workspaceId) => session?.id === head.session && session.token === head.session && session.workspaceId === workspaceId && session.generation === head.generation && typeof session.baseRevision === 'string' && session.baseRevision.length > 0 && Number.isSafeInteger(session.savedSequence) && session.savedSequence >= 0 && session.status === 'open';
const sameWrapper = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const compactSession = session => {
  const { checkpoint: _checkpoint, journalRaw: _journalRaw, ...metadata } = session;
  return metadata;
};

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

  const transaction = (mode, work) => {
    const run = db => new Promise((resolve, reject) => {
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
    // Lifecycle capture must be able to CREATE its final transaction before
    // returning to the browser, without awaiting even an already-open promise.
    return connection ? run(connection) : open().then(run);
  };

  const archive = (store, values) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const copies = request.result.filter(copy => copy.workspaceId === workspaceId);
      if (values.sourceKey && copies.some(copy => copy.dismissed && copy.sourceKey === values.sourceKey)) return;
      if (values.sourceKey && copies.some(copy => copy.sourceKey === values.sourceKey && copy.raw === values.raw && sameWrapper(copy.wrapper, values.wrapper))) return;
      if (copies.some(copy => copy.kind === values.kind && copy.raw === values.raw && sameWrapper(copy.wrapper, values.wrapper) && JSON.stringify(copy.session) === JSON.stringify(values.session))) return;
      store.add({ id: id(), workspaceId, createdAt: new Date().toISOString(), ordinal: Math.max(0, ...copies.map(copy => Number.isSafeInteger(copy.ordinal) ? copy.ordinal : 0)) + 1, ...values });
    };
  };
  const notices = revision => { try { storage?.setItem(WORKSPACE_NOTICE, JSON.stringify({ workspaceId, revision, nonce: id() })); } catch {} };
  const listRecoveries = () => transaction('readonly', (stores, done, guard) => {
    const headRequest = stores.heads.get(workspaceId);
    headRequest.onsuccess = guard(() => {
      const current = validHead(headRequest.result, workspaceId) ? decode(headRequest.result.wrapper) : null;
      const request = stores.recoveries.getAll();
      request.onsuccess = guard(() => done(request.result.filter(value => {
        if (value.workspaceId !== workspaceId || value.dismissed) return false;
        let candidate = decode(value.wrapper);
        if (!candidate && value.raw) { try { const parsed = JSON.parse(value.raw); candidate = decode(parsed.wrapper || parsed); } catch {} }
        return !current || !candidate || !sameWrapper(current, candidate);
      })));
    });
  });
  const removeCapturedJournal = copy => {
    try { if (storage?.getItem(copy.key) === copy.raw) storage.removeItem(copy.key); } catch {}
  };
  const pruneHistory = () => transaction('readwrite', (stores, done, guard) => {
    const sessions = stores.sessions.getAll();
    sessions.onsuccess = guard(() => {
      const ended = sessions.result.filter(value => value.workspaceId === workspaceId && value.status !== 'open').sort((a, b) => (b.generation || 0) - (a.generation || 0));
      for (const [index, value] of ended.entries()) {
        if (index >= MAX_ENDED_SESSIONS) stores.sessions.delete(value.id);
        else if ('checkpoint' in value || 'journalRaw' in value) stores.sessions.put(compactSession(value));
      }
    });
    const recoveries = stores.recoveries.getAll();
    recoveries.onsuccess = guard(() => {
      const copies = recoveries.result.filter(value => value.workspaceId === workspaceId).sort((a, b) => (b.ordinal || 0) - (a.ordinal || 0) || String(b.dismissedAt || b.createdAt).localeCompare(String(a.dismissedAt || a.createdAt)));
      for (const [index, copy] of copies.filter(value => !value.dismissed).entries()) if (index >= MAX_RECOVERIES) stores.recoveries.delete(copy.id);
      for (const [index, copy] of copies.filter(value => value.dismissed).entries()) if (index >= MAX_RECOVERY_TOMBSTONES) stores.recoveries.delete(copy.id);
    });
    done(true);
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
          const session = { id: token, token, workspaceId, generation: head.generation + 1, baseRevision: head.revision, savedSequence: 0, status: 'open', checkpoint: { sequence: 0, wrapper: head.wrapper } };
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
          let chosen = { wrapper: head.wrapper, sequence: previous.savedSequence };
          const checkpoint = previous.checkpoint;
          const checkpointWrapper = checkpoint && Number.isSafeInteger(checkpoint.sequence) && checkpoint.sequence > previous.savedSequence ? decode(checkpoint.wrapper) : null;
          if (checkpointWrapper) chosen = { wrapper: checkpointWrapper, sequence: checkpoint.sequence };
          if (checkpoint && ((!Number.isSafeInteger(checkpoint.sequence) || checkpoint.sequence < 0 || !decode(checkpoint.wrapper)) || (checkpoint.sequence === previous.savedSequence && !sameWrapper(checkpoint.wrapper, head.wrapper)))) {
            archive(stores.recoveries, { kind: 'invalid-checkpoint', sourceKey: `checkpoint:${previous.token}`, raw: JSON.stringify(checkpoint), wrapper: decode(checkpoint.wrapper), reason: 'An earlier copy could not be restored and was kept for export.' });
          }
          // An equal sequence is already acknowledged by the canonical head.
          // Neither a stale checkpoint nor a cache-delayed journal may replace it.
          if (final && final.sequence > chosen.sequence) chosen = final;
          if (journal.raw !== null) {
            if (!final) {
              let parsed; try { parsed = JSON.parse(journal.raw); } catch { parsed = null; }
              const obsolete = parsed?.protocol === 1 && parsed.workspaceId === workspaceId && parsed.token === previous.token && Number.isSafeInteger(parsed.sequence) && parsed.sequence <= chosen.sequence;
              if (!obsolete) archive(stores.recoveries, { kind: 'unused-exit-journal', sourceKey: journal.key, raw: journal.raw, wrapper: parsed?.workspaceId === workspaceId ? decode(parsed.wrapper) : null, reason: 'An earlier exit copy was kept separately from the saved workspace.' });
            }
            consumed = journal;
          }
          // The caller owns the native lock: the predecessor can no longer edit.
          // Read its acknowledged checkpoint and claim the successor atomically.
          head = { ...head, wrapper: chosen.wrapper, revision: chosen.sequence > previous.savedSequence ? id() : head.revision, session: null };
          stores.sessions.put({ ...compactSession(previous), status: 'sealed', finalSequence: chosen.sequence, resolvedRevision: head.revision, endedAt: new Date().toISOString() });
          begin();
        });
      });
    });
    if (consumed) removeCapturedJournal(consumed);
    if (observedHead || result.status === 'ready') await sweepJournals();
    await pruneHistory();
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

  const writeSnapshot = async ({ session, sequence, expectedHeadRevision, wrapper }, canonicalSave) => {
    if (!session || finalWritten.has(session.token)) throw failure('This writer session has already ended.');
    const canonical = decode(wrapper);
    if (!canonical || !Number.isSafeInteger(sequence) || sequence < 0) throw failure('Invalid workspace commit.');
    const result = await transaction('readwrite', (stores, done, guard, abort) => {
      // A previously-created transaction may finish after graceful release.
      // A call that only opens after release must not start new write work.
      if (finalWritten.has(session.token)) { abort(failure('This writer session has already ended.')); return; }
      const request = stores.heads.get(workspaceId);
      request.onsuccess = guard(() => {
        const head = request.result;
        if (!validHead(head, workspaceId) || head.session !== session.token || head.generation !== session.generation || (canonicalSave && head.revision !== expectedHeadRevision)) { abort(failure('Workspace ownership or revision changed. Your edits remain available for export.')); return; }
        const previousRequest = stores.sessions.get(session.token);
        previousRequest.onsuccess = guard(() => {
          const current = previousRequest.result;
          if (!validSession(current, head, workspaceId) || current.baseRevision !== session.baseRevision) { abort(failure('Workspace ownership changed.')); return; }
          const latestCheckpoint = current.checkpoint;
          const checkpointSequence = Number.isSafeInteger(latestCheckpoint?.sequence) && decode(latestCheckpoint.wrapper) ? latestCheckpoint.sequence : current.savedSequence;
          if (sequence < current.savedSequence || (!canonicalSave && sequence < checkpointSequence)) { abort(failure('An older workspace sequence was rejected.')); return; }
          if (sequence === current.savedSequence && !sameWrapper(canonical, head.wrapper)) { abort(failure('This workspace sequence was already saved with different content.')); return; }
          if (!canonicalSave && sequence === checkpointSequence && checkpointSequence > current.savedSequence && !sameWrapper(canonical, latestCheckpoint.wrapper)) { abort(failure('This checkpoint sequence already contains different content.')); return; }
          const revision = canonicalSave && sequence > current.savedSequence ? id() : head.revision;
          const checkpoint = checkpointSequence > sequence ? latestCheckpoint : { sequence, wrapper: sequence === current.savedSequence ? head.wrapper : canonical };
          if (canonicalSave && sequence > current.savedSequence) stores.heads.put({ ...head, wrapper: canonical, revision });
          stores.sessions.put({ ...current, savedSequence: canonicalSave ? sequence : current.savedSequence, checkpoint });
          done({ ok: true, revision, sequence });
        });
      });
    });
    if (canonicalSave) notices(result.revision);
    return result;
  };
  const commit = values => writeSnapshot(values, true);
  const checkpoint = values => writeSnapshot(values, false);

  const checkpointSync = ({ session, sequence, wrapper }) => {
    if (!session || finalWritten.has(session.token)) return { ok: false, reason: 'This writer session has already ended.' };
    const key = finalJournalKey(workspaceId, session.token);
    const raw = JSON.stringify({ protocol: 1, final: false, workspaceId, token: session.token, generation: session.generation, baseRevision: session.baseRevision, sequence, wrapper });
    try { if (!storage) throw failure('Synchronous recovery storage is unavailable.'); storage.setItem(key, raw); return { ok: true, key, raw }; }
    catch (error) { return { ok: false, key, raw, error, reason: 'The current exit checkpoint could not be saved. Export your workspace before leaving.' }; }
  };

  const finishSync = ({ session, sequence, wrapper }) => {
    if (!session || finalWritten.has(session.token)) return { ok: false, reason: 'This writer session has already ended.' };
    // Start the last IDB checkpoint synchronously while this connection exists.
    // The browser may still kill it before completion, so the optional journal
    // can retain newer unacknowledged edits; neither channel is a crash guarantee.
    const pending = connection ? track(checkpoint({ session, sequence, wrapper })) : null;
    if (pending) void pending.catch(() => {});
    finalWritten.add(session.token);
    const key = finalJournalKey(workspaceId, session.token);
    const raw = JSON.stringify({ protocol: 1, final: true, workspaceId, token: session.token, generation: session.generation, baseRevision: session.baseRevision, sequence, wrapper });
    let result;
    try { if (!storage) throw failure('Synchronous recovery storage is unavailable.'); storage.setItem(key, raw); result = { ok: true, key, raw }; }
    catch (error) { result = { ok: false, key, raw, error, reason: 'Final edits could not be journaled. Export the in-memory workspace before leaving.' }; }
    // close() aborts startup/cancel work. Lifecycle release instead lets existing
    // transactions finish: their session fence prevents any successor overwrite.
    unpublishedSession = null;
    ++openingEpoch;
    connection?.close(); connection = null; opening = null;
    return { ...result, optional: true, pending };
  };

  const resolveInterrupted = async ({ predecessor, journalHint } = {}) => {
    let preservedJournal;
    const result = await transaction('readwrite', (stores, done, guard, abort) => {
      const request = stores.heads.get(workspaceId);
      request.onsuccess = guard(() => {
        const head = request.result;
        if (!head || head.session !== predecessor.token || head.generation !== predecessor.generation) { abort(failure('The pending workspace changed. Reload before recovering.')); return; }
        const journal = journalRead(predecessor.token, journalHint);
        preservedJournal = journal;
        archive(stores.recoveries, { kind: 'interrupted-session', sourceKey: journal.key, reason: 'Earlier edits were kept separately before continuing.', wrapper: head.wrapper, raw: journal.raw, session: compactSession(predecessor) });
        stores.sessions.put({ ...compactSession(predecessor), status: 'interrupted', endedAt: new Date().toISOString() });
        stores.heads.put({ ...head, session: null });
        done({ ok: true });
      });
    });
    if (preservedJournal) removeCapturedJournal(preservedJournal);
    await pruneHistory();
    notices(id());
    return result;
  };

  const archiveJournal = async ({ key, raw }) => {
    if (!key?.startsWith(`${JOURNAL_PREFIX}${encodeURIComponent(workspaceId)}:`) || raw === null) return false;
    const token = key.slice(key.lastIndexOf(':') + 1);
    const result = await transaction('readwrite', (stores, done, guard) => {
      const request = stores.sessions.get(token);
      request.onsuccess = guard(() => {
        const session = request.result;
        let parsed; try { parsed = JSON.parse(raw); } catch { parsed = null; }
        const candidate = parsed?.workspaceId === workspaceId ? decode(parsed.wrapper) : null;
        if (session?.status === 'open') { done({ archived: false, remove: false }); return; }
        const final = session ? parseJournal(raw, session) : null;
        if (session?.status === 'sealed' && final && final.sequence <= (session.finalSequence ?? session.savedSequence)) { done({ archived: false, remove: true }); return; }
        if (!session) {
          archive(stores.recoveries, { kind: 'unknown-journal', sourceKey: key, raw, wrapper: candidate, reason: 'An earlier exit copy was kept separately from the saved workspace.' });
          done({ archived: true, remove: true }); return;
        }
        archive(stores.recoveries, { kind: 'late-final-journal', sourceKey: key, reason: 'Earlier exit edits were kept separately and did not replace your current workspace.', raw, wrapper: final?.wrapper || candidate, session: compactSession(session) });
        stores.sessions.put(compactSession(session));
        done({ archived: true, remove: true });
      });
    });
    if (result.remove) removeCapturedJournal({ key, raw });
    await pruneHistory();
    return result.archived;
  };

  const dismissRecovery = async recoveryId => {
    const result = await transaction('readwrite', (stores, done, guard) => {
      const request = stores.recoveries.get(recoveryId);
      request.onsuccess = guard(() => {
        const copy = request.result;
        if (!copy || copy.workspaceId !== workspaceId) { done({ ok: true }); return; }
        const all = stores.recoveries.getAll();
        all.onsuccess = guard(() => {
          const ordinal = Math.max(0, ...all.result.filter(value => value.workspaceId === workspaceId).map(value => Number.isSafeInteger(value.ordinal) ? value.ordinal : 0)) + 1;
          stores.recoveries.put({ id: copy.id, workspaceId, kind: copy.kind, sourceKey: copy.sourceKey, ordinal, createdAt: copy.createdAt, dismissedAt: new Date().toISOString(), dismissed: true });
          done({ ok: true });
        });
      });
    });
    await pruneHistory();
    notices(id());
    return result;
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

  const archiveLegacy = async raw => {
    const result = await transaction('readwrite', (stores, done) => {
      if (raw !== null) archive(stores.recoveries, { kind: 'legacy-change', reason: 'An older Planner tab changed legacy storage after migration. It cannot replace the transactional workspace.', raw });
      done(true);
    });
    await pruneHistory();
    return result;
  };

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
        if (previous) archive(stores.recoveries, { kind: 'reset-head', sourceKey: `head:${previous.revision}`, head: previous, wrapper: previous.wrapper, session: previous.session, reason: 'Workspace retained before explicit reset.' });
        for (const copy of journalCopies) archive(stores.recoveries, { kind: 'reset-raw', sourceKey: copy.key.startsWith(JOURNAL_PREFIX) ? copy.key : undefined, ...copy, reason: 'Raw bytes retained before explicit reset.' });
        if (previous?.session) {
          const sessionRequest = stores.sessions.get(previous.session);
          sessionRequest.onsuccess = guard(() => {
            const session = sessionRequest.result;
            if (!session) return;
            if (session.checkpoint) archive(stores.recoveries, { kind: 'reset-checkpoint', sourceKey: `checkpoint:${session.token}`, wrapper: decode(session.checkpoint.wrapper), reason: 'Edits were kept before resetting the workspace.' });
            stores.sessions.put({ ...compactSession(session), status: 'interrupted', reset: true, endedAt: new Date().toISOString() });
          });
        }
        const wrapper = seedWrapper();
        const head = { id: workspaceId, wrapper, revision: id(), generation: Number.isSafeInteger(previous?.generation) && previous.generation >= 0 && previous.generation < Number.MAX_SAFE_INTEGER - 1 ? previous.generation + 1 : 1, session: null };
        stores.heads.put(head);
        done({ ok: true, wrapper, revision: head.revision });
      });
    });
    for (const copy of journalCopies) if (copy.key.startsWith(JOURNAL_PREFIX)) removeCapturedJournal(copy);
    await pruneHistory();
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

  return { open: (...args) => track(open(...args)), acquire: (...args) => track(acquire(...args)), read: (...args) => track(read(...args)), commit: (...args) => track(commit(...args)), checkpoint: (...args) => track(checkpoint(...args)), checkpointSync, finishSync, dismissRecovery: (...args) => track(dismissRecovery(...args)), resolveInterrupted: (...args) => track(resolveInterrupted(...args)), archiveJournal: (...args) => track(archiveJournal(...args)), archiveLegacy: (...args) => track(archiveLegacy(...args)), reset: (...args) => track(reset(...args)), exportStored: (...args) => track(exportStored(...args)), close, whenIdle: () => Promise.allSettled(Array.from(operations)), finalJournalKey: token => finalJournalKey(workspaceId, token) };
}
