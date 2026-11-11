import { useState, useEffect, useRef, useMemo, useId } from 'react';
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

export function TimePicker({ value, onChange, ariaLabel = 'Time', className = '', disabled = false }) {
  const [open, setOpen] = useState(false);
  const [activeValue, setActiveValue] = useState(value || '09:00');
  const listRef = useRef(null);
  const triggerRef = useRef(null);
  const triggerPointerRef = useRef(false);
  const scrollRequestedRef = useRef(false);
  const listId = useId();
  const close = (restoreFocus = false) => {
    triggerPointerRef.current = false;
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };
  const ref = useOutsideClick(() => close(), open);
  // Shared Escape stack: closes this popover only, leaving the drawer open.
  useEscapeClose(open, () => close(true));

  const options = useMemo(() => {
    const out = [];
    for (let m = 0; m < 24 * 60; m += STEP_MINUTES) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      out.push(`${hh}:${mm}`);
    }
    return out;
  }, []);
  const displayedOptions = value && !options.includes(value) ? [value, ...options] : options;
  const activeIndex = Math.max(0, displayedOptions.indexOf(activeValue));
  const optionId = index => `${listId}-option-${index}`;
  const openList = () => {
    if (disabled) return;
    triggerPointerRef.current = false;
    scrollRequestedRef.current = true;
    setActiveValue(value || '09:00');
    setOpen(true);
  };
  const commit = selected => { onChange(selected); close(true); };
  const onListKeyDown = event => {
    const step = { ArrowDown: activeIndex + 1, ArrowUp: activeIndex - 1, Home: 0, End: displayedOptions.length - 1 }[event.key];
    if (typeof step === 'number') {
      event.preventDefault();
      scrollRequestedRef.current = true;
      setActiveValue(displayedOptions[Math.min(Math.max(0, step), displayedOptions.length - 1)]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      commit(displayedOptions[activeIndex]);
    }
  };
  useEffect(() => { if (open) listRef.current?.focus(); }, [open]);

  // Scroll the current time into view when opening, so 3pm doesn't require
  // scrolling from midnight.
  useEffect(() => {
    if (!open || !listRef.current || !scrollRequestedRef.current) return;
    scrollRequestedRef.current = false;
    const active = listRef.current.querySelector('[data-highlighted="true"]');
    // Optional-call: scrollIntoView is absent in jsdom and older embedded
    // webviews, and a missing scroll must never take the picker down with it.
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeValue]);

  return (
    <div
      className={`relative ${className}`}
      ref={ref}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onPointerDown={() => {
          triggerPointerRef.current = open;
          // WebKit does not consistently focus buttons on a pointer click.
          // Give blur a concrete destination before the click toggles closed.
          if (open) triggerRef.current?.focus();
        }}
        onPointerCancel={() => { triggerPointerRef.current = false; }}
        onClick={() => {
          triggerPointerRef.current = false;
          if (open) close(true);
          else openList();
        }}
        onKeyDown={event => {
          if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
            event.preventDefault();
            openList();
          }
        }}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={`w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg border bg-white dark:bg-gray-800 transition-all text-left disabled:opacity-50 disabled:cursor-not-allowed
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
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-label={ariaLabel}
          aria-activedescendant={optionId(activeIndex)}
          onKeyDown={onListKeyDown}
          onBlur={event => {
            if (event.relatedTarget === triggerRef.current && triggerPointerRef.current) return;
            if (!event.currentTarget.contains(event.relatedTarget)) close();
          }}
          className="absolute top-full left-0 mt-1.5 z-50 bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-1.5 w-36 max-h-60 overflow-y-auto animate-fade-in focus:outline-none"
        >
          {/* A time that isn't on the 15-minute grid (imported data) still shows
              up rather than silently vanishing from the list. */}
          {displayedOptions.map((t, index) => (
            <Option key={t} id={optionId(index)} time={t} active={t === value} highlighted={index === activeIndex} onSelect={commit} onActivate={() => { scrollRequestedRef.current = false; setActiveValue(t); }} />
          ))}
        </div>
      )}
    </div>
  );
}

function Option({ id, time, active, highlighted, onSelect, onActivate }) {
  return (
    <button
      type="button"
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={active}
      data-active={active ? 'true' : 'false'}
      data-highlighted={highlighted ? 'true' : 'false'}
      onClick={() => onSelect(time)}
      onMouseEnter={onActivate}
      className={`w-full text-left px-2.5 py-1.5 text-sm rounded-lg transition-colors ${active
        ? 'bg-blue-600 text-white font-medium'
        : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'} ${highlighted ? 'ring-2 ring-inset ring-gray-900 dark:ring-gray-100' : ''}`}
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
