import { useEffect, useRef } from 'react';

// Close-on-outside-click for popovers. Returns the ref to attach to the
// popover's container. One shared definition instead of a copy per popover.
export function useOutsideClick(onOutside, active = true) {
  const ref = useRef(null);
  const onOutsideRef = useRef(onOutside);
  // Synced in an effect rather than during render (writing a ref while
  // rendering isn't safe under StrictMode/concurrent). The handler only fires
  // on user input, which is always after effects have run, so it never sees a
  // stale callback.
  useEffect(() => { onOutsideRef.current = onOutside; });

  useEffect(() => {
    if (!active) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onOutsideRef.current?.();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [active]);

  return ref;
}
