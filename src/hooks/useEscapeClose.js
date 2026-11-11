import { useEffect, useRef } from 'react';

// Document-level Escape handling for stacked overlays. Every open overlay
// registers on a shared stack and Escape only closes the TOPMOST one — so
// dismissing a confirm dialog no longer also closes the panel beneath it,
// and closing a drawer requires one Escape per layer.
const stack = [];

// Workspace-level commands must not mutate the content behind an interactive
// overlay, including when focus temporarily leaves its DOM subtree.
export function hasActiveOverlay() {
  return stack.length > 0;
}

export function useEscapeClose(active, onClose) {
  const onCloseRef = useRef(onClose);
  // Synced in an effect, not during render — see useOutsideClick. Escape is a
  // user event, so the ref is always current by the time it's read.
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    if (!active) return;
    const token = {};
    stack.push(token);
    const handler = (e) => {
      if (e.key !== 'Escape') return;
      if (stack[stack.length - 1] !== token) return; // a newer overlay is on top
      onCloseRef.current?.();
    };
    document.addEventListener('keydown', handler);
    return () => {
      const i = stack.indexOf(token);
      if (i !== -1) stack.splice(i, 1);
      document.removeEventListener('keydown', handler);
    };
  }, [active]);
}
