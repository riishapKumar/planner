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
    try {
      // Reload under the lock, before publishing edit permission. A tab that
      // waited may have an arbitrarily old React snapshot.
      onAcquire();
      onStatus('writer');
      await new Promise(resolve => { releaseHold = resolve; });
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
export async function resetStoredWorkspace(locks = browserLocks()) {
  if (!locks?.request) return { ok: false, reason: 'Browser coordination is unavailable. Export your data and use a browser with Web Locks to reset safely.' };
  try {
    return await locks.request(WORKSPACE_LOCK, { mode: 'exclusive', ifAvailable: true }, lock => {
      if (!lock) return { ok: false, reason: 'Another tab is editing this workspace. Close it before resetting.' };
      try {
        const raw = localStorage.getItem('planner_v1');
        if (raw !== null) localStorage.setItem('planner_v1_backup_unreadable', raw);
        localStorage.removeItem('planner_v1');
        return { ok: true };
      } catch {
        return { ok: false, reason: 'Browser storage is unavailable. Your stored workspace has not been reset. You can still export a backup.' };
      }
    });
  } catch {
    return { ok: false, reason: 'Could not obtain safe workspace ownership. Reload and try again.' };
  }
}
