import { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { useEscapeClose } from '../../hooks/useEscapeClose';

// Button-plus-listbox pattern (ARIA APG "Select-Only"): the trigger stays a real
// <button>, and opening moves focus into the listbox, which tracks the active
// option with aria-activedescendant. Options therefore carry NO tabindex —
// this is the activedescendant pattern, not roving tabindex, and mixing the two
// half-and-half is what leaves screen-reader users stranded.
//
// `label` is the contextual name ("Bucket", "Priority"). Announcing only the
// selected value tells you what is chosen but never what it chooses.
export function CustomSelect({ value, onChange, options, label, className = '', disabled = false }) {
  const [open, setOpen] = useState(false);
  const [activeValue, setActiveValue] = useState(value);
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const listboxId = useId();
  const optionId = (v) => `${listboxId}-opt-${v}`;

  const ref = useOutsideClick(() => setOpen(false), open);
  // Escape goes through the shared stack so only the topmost overlay closes —
  // the popover first, then the drawer behind it.
  useEscapeClose(open, () => close({ restoreFocus: true }));

  const selected = options.find(o => o.value === value);
  const activeIndex = Math.max(0, options.findIndex(o => o.value === activeValue));

  function close({ restoreFocus = false } = {}) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  function openList() {
    if (disabled) return;
    // The active position starts on the current selection, so arrowing moves
    // from where you are rather than from the top of the list.
    setActiveValue(value);
    setOpen(true);
  }

  // Focus the listbox itself; the active option is conveyed by activedescendant.
  useEffect(() => { if (open) listRef.current?.focus(); }, [open]);

  const commit = (v) => { onChange(v); close({ restoreFocus: true }); };

  const onTriggerKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openList();
    }
  };

  const onListKeyDown = (e) => {
    const move = (next) => {
      e.preventDefault();
      const clamped = Math.min(Math.max(next, 0), options.length - 1);
      setActiveValue(options[clamped]?.value);
    };
    if (e.key === 'ArrowDown') return move(activeIndex + 1);
    if (e.key === 'ArrowUp') return move(activeIndex - 1);
    if (e.key === 'Home') return move(0);
    if (e.key === 'End') return move(options.length - 1);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const opt = options[activeIndex];
      if (opt) commit(opt.value);
      return;
    }
    // Tab closes and lets focus move on naturally — no trapping.
    if (e.key === 'Tab') close();
  };

  return (
    <div className={`relative ${className}`} ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onTriggerKeyDown}
        aria-label={label ? `${label}: ${selected?.label ?? value}` : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-disabled={disabled || undefined}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm rounded-lg border bg-white dark:bg-gray-800 text-gray-900 dark:text-white transition-all text-left disabled:opacity-50 disabled:cursor-not-allowed
          ${open
            ? 'border-blue-400 ring-2 ring-blue-500/20 dark:border-blue-500'
            : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
          }`}
      >
        <span className="flex-1 truncate">{selected?.label ?? value}</span>
        <ChevronDown size={13} className={`text-gray-400 flex-shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={options[activeIndex] ? optionId(options[activeIndex].value) : undefined}
          onKeyDown={onListKeyDown}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}
          className="absolute top-full left-0 right-0 mt-1.5 z-50 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 py-1 overflow-hidden animate-fade-in focus:outline-none"
        >
          {options.map(opt => {
            const isSelected = opt.value === value;
            const isActive = opt.value === options[activeIndex]?.value;
            return (
              // Options are intentionally NOT focusable and carry no key
              // handlers: this is the aria-activedescendant pattern, where the
              // listbox keeps DOM focus and points at the active option. Making
              // them focusable would be the roving-tabindex pattern, and mixing
              // the two is exactly what the brief rules out.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
              <div
                key={opt.value}
                id={optionId(opt.value)}
                role="option"
                aria-selected={isSelected}
                onClick={() => commit(opt.value)}
                onMouseEnter={() => setActiveValue(opt.value)}
                // Selected and active are visually distinct: selection is the
                // blue text + check, the active position is the ring.
                className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-left cursor-pointer transition-colors
                  ${isSelected
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 font-medium'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}
                  ${isActive ? 'ring-2 ring-inset ring-blue-500/50' : ''}`}
              >
                <span className="flex-1">{opt.label}</span>
                {isSelected && <Check size={13} className="text-blue-600 dark:text-blue-400 flex-shrink-0" />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
