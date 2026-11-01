import '@testing-library/jest-dom';
import { afterEach, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { createTestLocks } from './locks';

beforeEach(() => {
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

afterEach(() => {
  cleanup();
  localStorage.clear();
  // The app deep-links through the URL hash, and jsdom keeps it between tests.
  // Without this, one test navigating to #/my-tasks silently boots every later
  // test into that view instead of the board.
  if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
});
