import { useState, useEffect, useRef, useMemo } from 'react';
import { Clock } from 'lucide-react';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { useEscapeClose } from '../../hooks/useEscapeClose';

// Replaces <input type="time">. The native control's dropdown is browser
// chrome rendered outside the document, so it can't be styled — it showed up
// as a square, unthemed panel next to the rounded DatePicker. This mirrors
// DatePicker's trigger + popover instead.
//
// Value stays a 24h 'HH:mm' string so the stored shape is unchanged; only the
// display is 12h.
const STEP_MINUTES = 15;

export function TimePicker({ value, onChange, ariaLabel = 'Time', className = '' }) {
  const [open, setOpen] = useState(false);
  const listRef = useRef(null);
  const ref = useOutsideClick(() => setOpen(false), open);
  // Shared Escape stack: closes this popover only, leaving the drawer open.
  useEscapeClose(open, () => setOpen(false));

  const options = useMemo(() => {
    const out = [];
    for (let m = 0; m < 24 * 60; m += STEP_MINUTES) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      out.push(`${hh}:${mm}`);
    }
    return out;
  }, []);

  // Scroll the current time into view when opening, so 3pm doesn't require
  // scrolling from midnight.
  useEffect(() => {
    if (!open || !listRef.current) return;
    const active = listRef.current.querySelector('[data-active="true"]');
    // Optional-call: scrollIntoView is absent in jsdom and older embedded
    // webviews, and a missing scroll must never take the picker down with it.
    active?.scrollIntoView?.({ block: 'center' });
  }, [open]);

  return (
    <div
      className={`relative ${className}`}
      ref={ref}
    >
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-label={ariaLabel}
        aria-expanded={open}
        className={`w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg border bg-white dark:bg-gray-800 transition-all text-left
          ${open
            ? 'border-blue-400 ring-2 ring-blue-500/20 dark:border-blue-500'
            : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
          }`}
      >
        <Clock size={13} className="text-gray-400 flex-shrink-0" />
        <span className="flex-1 text-gray-900 dark:text-white whitespace-nowrap">{to12h(value)}</span>
      </button>

      {open && (
        <div
          ref={listRef}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute top-full left-0 mt-1.5 z-50 bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-1.5 w-36 max-h-60 overflow-y-auto animate-fade-in"
        >
          {/* A time that isn't on the 15-minute grid (imported data) still shows
              up rather than silently vanishing from the list. */}
          {value && !options.includes(value) && (
            <Option time={value} active onSelect={v => { onChange(v); setOpen(false); }} />
          )}
          {options.map(t => (
            <Option key={t} time={t} active={t === value} onSelect={v => { onChange(v); setOpen(false); }} />
          ))}
        </div>
      )}
    </div>
  );
}

function Option({ time, active, onSelect }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      data-active={active ? 'true' : 'false'}
      onClick={() => onSelect(time)}
      className={`w-full text-left px-2.5 py-1.5 text-sm rounded-lg transition-colors ${active
        ? 'bg-blue-600 text-white font-medium'
        : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
    >
      {to12h(time)}
    </button>
  );
}

export function to12h(hhmm) {
  const [h, m] = (hhmm || '09:00').split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}
