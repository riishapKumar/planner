// Web Locks serialize ownership atomically across tabs on this origin. Neither
// storage events nor localStorage revision checks can replace that guarantee.
export const WORKSPACE_LOCK = 'planner-workspace-writer-v1';

export function browserLocks() {
  try { return navigator.locks; } catch { return undefined; }
}

export function createWorkspaceLease({ locks = browserLocks(), onAcquire, onStatus }) {
  let active = true;
  let owned = false;
  let releaseHold;
  const controller = new AbortController();
  const lease = {
    get ownsLock() { return active && owned; },
    release() {
      active = false;
      owned = false;
      controller.abort();
      releaseHold?.();
    },
  };

  if (!locks?.request) {
    onStatus('unsupported');
    return lease;
  }

  const hold = async (lock) => {
    if (!active) return;
    if (!lock) { onStatus('readonly'); return; }
    owned = true;
    const held = new Promise(resolve => { releaseHold = resolve; });
    try {
      // Reload under the lock, before publishing edit permission. A tab that
      // waited may have an arbitrarily old React snapshot.
      await onAcquire();
      if (!active) return;
      onStatus('writer');
      await held;
    } finally {
      owned = false;
    }
  };

  try {
    Promise.resolve(locks.request(WORKSPACE_LOCK, {
      mode: 'exclusive', ifAvailable: true,
    }, hold)).then(() => {
      if (!active || owned) return;
      return locks.request(WORKSPACE_LOCK, { mode: 'exclusive', signal: controller.signal }, hold);
    }).catch(error => {
      if (active && error?.name !== 'AbortError') onStatus('unavailable');
    });
  } catch {
    onStatus('unavailable');
  }
  return lease;
}

// Recovery lives outside PlannerProvider, so reset takes its own lock rather
// than assuming a crashed or backgrounded provider still owns the workspace.
export async function resetStoredWorkspace(locks = browserLocks(), createRepository) {
  if (!locks?.request) return { ok: false, reason: 'Browser coordination is unavailable. Export your data and use a browser with Web Locks to reset safely.' };
  if (typeof createRepository !== 'function') return { ok: false, reason: 'A verified workspace repository is required to reset safely.' };
  try {
    return await locks.request(WORKSPACE_LOCK, { mode: 'exclusive', ifAvailable: true }, async lock => {
      if (!lock) return { ok: false, reason: 'Another tab is editing this workspace. Close it before resetting.' };
      const repository = createRepository();
      try { await repository.reset(); return { ok: true }; }
      catch { return { ok: false, reason: 'Transactional storage or recovery backups are unavailable. Nothing has been reset. Export your data and reload.' }; }
      finally { await repository.close(); }
    });
  } catch {
    return { ok: false, reason: 'Could not obtain safe workspace ownership. Reload and try again.' };
  }
}
