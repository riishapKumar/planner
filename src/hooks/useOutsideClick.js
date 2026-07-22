import { useEffect, useRef } from 'react';

// Close-on-outside-click for popovers. Returns the ref to attach to the
// popover's container. One shared definition instead of a copy per popover.
export function useOutsideClick(onOutside, active = true) {
  const ref = useRef(null);
  const onOutsideRef = useRef(onOutside);
  onOutsideRef.current = onOutside;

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
