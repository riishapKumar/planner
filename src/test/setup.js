import '@testing-library/jest-dom';
import { afterEach, beforeEach, vi } from 'vitest';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';

const repositories = vi.hoisted(() => new Set());
vi.mock('../utils/workspaceRepository', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, createWorkspaceRepository: options => { const repository = actual.createWorkspaceRepository(options); repositories.add(repository); return repository; } };
});
if (!globalThis.structuredClone) globalThis.structuredClone = value => deserialize(serialize(value));
import { cleanup } from '@testing-library/react';
import { createTestLocks } from './locks';

beforeEach(() => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
  Object.defineProperty(globalThis, 'IDBKeyRange', { configurable: true, value: IDBKeyRange });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: createTestLocks() });
});

// jsdom doesn't implement these; some UI libs touch them.
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  });
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}

afterEach(async () => {
  cleanup();
  await Promise.allSettled(Array.from(repositories, repository => repository.close()));
  repositories.clear();
  localStorage.clear();
  // The app deep-links through the URL hash, and jsdom keeps it between tests.
  // Without this, one test navigating to #/my-tasks silently boots every later
  // test into that view instead of the board.
  if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
});
