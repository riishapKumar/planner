import { useState, useRef, useEffect, useMemo } from 'react';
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
  const popoverRef = useOutsideClick(() => setOpen(false), open);

  useEscapeClose(open, () => setOpen(false));
  useEffect(() => { if (open) inputRef.current?.focus(); else setQuery(''); }, [open]);

  const all = useMemo(
    () => Object.values(members).sort((a, b) => a.name.localeCompare(b.name)),
    [members]
  );
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(m => m.name.toLowerCase().includes(q) || (m.email || '').toLowerCase().includes(q));
  }, [all, query]);

  useEffect(() => { setActiveIndex(0); }, [query]);

  const selected = selectedIds.map(id => members[id]).filter(Boolean);

  const toggle = (id) => {
    onChange(selectedIds.includes(id) ? selectedIds.filter(x => x !== id) : [...selectedIds, id]);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIndex(i => Math.min(i + 1, matches.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIndex(i => Math.max(i - 1, 0)); }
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
        <span className="text-xs text-gray-400 dark:text-gray-500">{emptyText}</span>
      )}

      {/* The outside-click ref wraps the trigger AND the popover, matching
          CustomSelect/DatePicker/TimePicker. With it on the popover alone, a
          click on the open trigger was "outside": mousedown closed the popover
          and the click then reopened it, so the trigger could never close it. */}
      <div className="relative" ref={popoverRef}>
        <button
          onClick={() => setOpen(o => !o)}
          aria-label={label}
          aria-expanded={open}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border border-dashed border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-400 hover:border-blue-400 hover:text-blue-600 transition-colors"
        >
          <Plus size={12} /> {label}
        </button>

        {open && (
          <div className="absolute z-30 mt-1 w-60 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg overflow-hidden">
            <div className="flex items-center gap-2 px-2.5 py-2 border-b border-gray-100 dark:border-gray-700">
              <Search size={13} className="text-gray-400 flex-shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search people"
                aria-label="Search people"
                className="w-full bg-transparent text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none"
              />
            </div>
            <div className="max-h-56 overflow-y-auto py-1">
              {matches.length === 0 && (
                <p className="px-3 py-2 text-xs text-gray-400">No people match “{query}”.</p>
              )}
              {matches.map((m, i) => {
                const isSelected = selectedIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    onClick={() => toggle(m.id)}
                    onMouseEnter={() => setActiveIndex(i)}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-left transition-colors ${i === activeIndex ? 'bg-gray-50 dark:bg-gray-700' : ''}`}
                  >
                    <Avatar name={m.name} color={m.color} size="sm" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm text-gray-900 dark:text-white truncate">{m.name}</span>
                      {m.email && <span className="block text-[11px] text-gray-400 truncate">{m.email}</span>}
                    </span>
                    {isSelected && <Check size={14} className="text-blue-600 flex-shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
