import { useState, useRef, useEffect, useMemo, useId } from 'react';
import { Plus, Search, X, User, Check } from 'lucide-react';
import { Avatar } from './Avatar';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { useEscapeClose } from '../../hooks/useEscapeClose';

// Multi-select member picker that stays a constant height no matter how many
// members exist: selected people render as removable chips, everyone else lives
// behind a searchable popover. Replaces the old pattern of mapping every member
// inline, which wrapped into several rows once a plan had ~10+ people.
export function MemberPicker({
  members,                 // id-keyed member map
  selectedIds = [],
  onChange,                // (nextIds) => void
  allowUnassigned = false, // renders an explicit "Unassigned" toggle (filters)
  unassignedSelected = false,
  onToggleUnassigned,
  label = 'Assign',
  emptyText = 'No one assigned',
  // Distinguishes otherwise-identical control names when more than one picker
  // is on screen (a person can be both an assignee and a meeting attendee).
  noun = null,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const triggerRef = useRef(null);
  const listboxId = useId();
  const dialogId = `${listboxId}-dialog`;
  const listRef = useRef(null);
  const optionId = (id) => `${listboxId}-opt-${id}`;
  const popoverRef = useOutsideClick(() => setOpen(false), open);

  const close = ({ restoreFocus = false } = {}) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEscapeClose(open, () => close({ restoreFocus: true }));
  useEffect(() => { if (open) inputRef.current?.focus(); else setQuery(''); }, [open]);

  const all = useMemo(
    () => Object.values(members).sort((a, b) => a.name.localeCompare(b.name)),
    [members]
  );
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    // String() rather than `|| ''`: a non-string email survives the `||` and
    // then throws on toLowerCase. Normalization keeps that out of stored data,
    // but a UI primitive shouldn't crash on an unexpected prop either.
    return all.filter(m => String(m.name ?? '').toLowerCase().includes(q) || String(m.email ?? '').toLowerCase().includes(q));
  }, [all, query]);

  useEffect(() => { setActiveIndex(0); }, [query]);

  // aria-activedescendant moves the ACTIVE row without moving DOM focus, so the
  // browser never scrolls it into view by itself. Without this, arrowing down a
  // long member list walks off the bottom of the visible area.
  useEffect(() => {
    if (!open) return;
    const active = listRef.current?.querySelector('[data-active="true"]');
    // Optional-call: jsdom and some embedded webviews lack scrollIntoView, and a
    // missing scroll must never take the picker down with it.
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex, query]);

  const selected = selectedIds.map(id => members[id]).filter(Boolean);

  const toggle = (id) => {
    onChange(selectedIds.includes(id) ? selectedIds.filter(x => x !== id) : [...selectedIds, id]);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex(i => Math.min(i + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Home') { e.preventDefault(); setActiveIndex(0); }
    else if (e.key === 'End') { e.preventDefault(); setActiveIndex(Math.max(0, matches.length - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); const m = matches[activeIndex]; if (m) toggle(m.id); }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {allowUnassigned && (
        <button
          onClick={onToggleUnassigned}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-all ${unassignedSelected ? 'bg-blue-600 text-white border-blue-600' : 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:border-gray-300'}`}
        >
          <User size={12} /> Unassigned
        </button>
      )}

      {selected.map(m => (
        <span key={m.id} className="flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-lg text-xs border bg-blue-600 text-white border-blue-600">
          <Avatar name={m.name} color={m.color} size="xs" />
          {m.name.split(' ')[0]}
          <button onClick={() => toggle(m.id)} aria-label={noun ? `Remove ${m.name} from ${noun}` : `Remove ${m.name}`} className="p-0.5 rounded hover:bg-white/20 transition-colors">
            <X size={11} />
          </button>
        </span>
      ))}

      {selected.length === 0 && !allowUnassigned && (
        <span className="text-xs text-gray-500 dark:text-gray-400">{emptyText}</span>
      )}

      {/* The outside-click ref wraps the trigger AND the popover, matching
          CustomSelect/DatePicker/TimePicker. With it on the popover alone, a
          click on the open trigger was "outside": mousedown closed the popover
          and the click then reopened it, so the trigger could never close it. */}
      <div className="relative" ref={popoverRef}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (open ? close() : setOpen(true))}
          // Call sites already give distinct labels ("Assign" vs "Add person"),
          // so the noun is only needed to disambiguate the remove-chip buttons.
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? dialogId : undefined}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-dashed border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:border-blue-400 hover:text-blue-600 transition-colors"
        >
          <Plus size={12} /> {label}
        </button>

        {open && (
          <div
            id={dialogId}
            role="dialog"
            aria-label={label}
            className="absolute z-30 mt-1 w-60 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg overflow-hidden"
          >
            <div className="flex items-center gap-2 px-2.5 py-2 border-b border-gray-100 dark:border-gray-700">
              <Search size={13} className="text-gray-400 flex-shrink-0" />
              {/* Combobox: the input keeps DOM focus and points at the active
                  result with aria-activedescendant, so arrowing through people
                  never moves focus out of the field being typed in. */}
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search people"
                aria-label="Search people"
                role="combobox"
                aria-expanded="true"
                aria-controls={listboxId}
                aria-autocomplete="list"
                aria-activedescendant={matches[activeIndex] ? optionId(matches[activeIndex].id) : undefined}
                className="w-full bg-transparent text-sm text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none"
              />
            </div>
            {/* An empty result set is announced, not just drawn — otherwise a
                search that finds nothing is silent for a screen-reader user. */}
            {matches.length === 0 && (
              <p role="status" className="px-3 py-2 text-xs text-gray-500 dark:text-gray-400">No people match “{query}”.</p>
            )}
            <div ref={listRef} id={listboxId} role="listbox" aria-label="People" aria-multiselectable="true" className="max-h-56 overflow-y-auto py-1">
              {matches.map((m, i) => {
                const isSelected = selectedIds.includes(m.id);
                return (
                  // Not focusable and no key handlers by design: the input keeps
                  // focus and drives this list via aria-activedescendant.
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
                  <div
                    key={m.id}
                    id={optionId(m.id)}
                    role="option"
                    aria-selected={isSelected}
                    data-active={i === activeIndex ? 'true' : undefined}
                    onClick={() => toggle(m.id)}
                    onMouseEnter={() => setActiveIndex(i)}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left cursor-pointer transition-colors ${i === activeIndex ? 'bg-gray-50 dark:bg-gray-700 ring-2 ring-inset ring-blue-500/40' : ''}`}
                  >
                    <Avatar name={m.name} color={m.color} size="sm" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-gray-900 dark:text-white truncate">{m.name}</span>
                      {m.email && <span className="block text-[11px] text-gray-500 dark:text-gray-300 truncate">{m.email}</span>}
                    </span>
                    {isSelected && <Check size={14} className="text-blue-600 flex-shrink-0" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
