export function readSetting(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writeSetting(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

export function removeSetting(key) {
  try { localStorage.removeItem(key); return true; } catch { return false; }
}

// Tab-local emergency copy for ErrorBoundary after the provider has unmounted.
// This is deliberately not another persistence channel.
let recoveryWorkspace = null;
export function rememberWorkspace(state) { recoveryWorkspace = state; }
export function lastWorkspace() { return recoveryWorkspace; }
