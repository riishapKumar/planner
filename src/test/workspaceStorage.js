import { WORKSPACE_DATABASE, DEFAULT_WORKSPACE } from '../utils/workspaceRepository';

// Test-only reader of the actual transactionally acknowledged canonical head.
// It never consults the legacy localStorage migration source.
export function readStoredWorkspace() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(WORKSPACE_DATABASE, 1);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('heads', 'readonly');
      const get = tx.objectStore('heads').get(DEFAULT_WORKSPACE);
      let wrapper = null;
      get.onsuccess = () => { wrapper = get.result?.wrapper || null; };
      tx.oncomplete = () => { db.close(); resolve(wrapper); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
