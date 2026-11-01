// Synchronous grants make existing RTL render() calls deterministic. Holding,
// queuing and aborting retain Web Locks semantics; browser tests use the real API.
export function createTestLocks() {
  const held = new Set();
  const waiting = [];
  const run = (entry) => {
    const { name, callback, resolve, reject } = entry;
    held.add(name);
    let result;
    try { result = callback({ name, mode: 'exclusive' }); } catch (error) { result = Promise.reject(error); }
    Promise.resolve(result).then(resolve, reject).finally(() => {
      held.delete(name);
      const index = waiting.findIndex(item => item.name === name);
      if (index !== -1) run(waiting.splice(index, 1)[0]);
    });
  };
  return {
    request(name, options, callback) {
      return new Promise((resolve, reject) => {
        if (options.signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
        const entry = { name, callback, resolve, reject };
        if (!held.has(name)) { run(entry); return; }
        if (options.ifAvailable) {
          try { resolve(callback(null)); } catch (error) { reject(error); }
          return;
        }
        waiting.push(entry);
        options.signal?.addEventListener('abort', () => {
          const index = waiting.indexOf(entry);
          if (index !== -1) waiting.splice(index, 1);
          reject(new DOMException('Aborted', 'AbortError'));
        }, { once: true });
      });
    },
  };
}
