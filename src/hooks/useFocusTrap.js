import { useEffect, useRef } from 'react';

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'textarea:not([disabled])',
  'input:not([disabled])', 'select:not([disabled])', '[tabindex]:not([tabindex="-1"])',
].join(',');

// Traps Tab focus within `active` container, restores focus to the previously
// focused element on close, and moves initial focus inside on open.
// Escape handling stays with each component (they already handle it).
export function useFocusTrap(active) {
  const ref = useRef(null);
  const restoreRef = useRef(null);

  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    if (!node) return;

    restoreRef.current = document.activeElement;

    const focusables = () => Array.from(node.querySelectorAll(FOCUSABLE)).filter(el => el.offsetParent !== null);

    // Move focus inside (first focusable, or the container itself).
    const first = focusables()[0];
    (first || node).focus?.();

    const onKeyDown = (e) => {
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) { e.preventDefault(); return; }
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };

    node.addEventListener('keydown', onKeyDown);
    return () => {
      node.removeEventListener('keydown', onKeyDown);
      const toRestore = restoreRef.current;
      if (toRestore && typeof toRestore.focus === 'function') toRestore.focus();
    };
  }, [active]);

  return ref;
}
