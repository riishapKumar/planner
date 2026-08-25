import { useState, useEffect, useRef, useMemo } from 'react';
import { Search } from 'lucide-react';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { useFocusTrap } from '../../hooks/useFocusTrap';

// A searchable command/navigation palette. `entries` is a flat array of
// { id, label, section, icon?, keywords?, run } objects built by the caller.
export function CommandPalette({ open, onClose, entries }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const trapRef = useFocusTrap(open);
  useEscapeClose(open, onClose);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      const t = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(t);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? entries.filter(e => `${e.label} ${e.keywords || ''} ${e.section}`.toLowerCase().includes(q))
      : entries;
    return list.slice(0, 50);
  }, [entries, query]);

  useEffect(() => { setActive(0); }, [query]);

  // Keep the highlighted row in view.
  useEffect(() => {
    const node = listRef.current?.children[active];
    node?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const run = (entry) => { onClose(); entry?.run?.(); };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (results[active]) run(results[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[12vh] px-4">
      <div aria-hidden="true" className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div ref={trapRef} role="dialog" aria-modal="true" aria-label="Command palette" tabIndex={-1}
        className="relative w-full max-w-lg bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 overflow-hidden focus:outline-none">
        <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-700">
          <Search size={16} className="text-gray-400 flex-shrink-0" />
          <input
            ref={inputRef} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onKeyDown}
            placeholder="Search commands, plans, tasks…" aria-label="Command palette search"
            className="flex-1 bg-transparent outline-none text-sm text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 min-w-0"
          />
          <kbd className="hidden sm:block text-[10px] text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-gray-600 rounded px-1.5 py-0.5">Esc</kbd>
        </div>
        <div ref={listRef} className="max-h-80 overflow-y-auto scrollbar-thin py-1">
          {results.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-gray-500 dark:text-gray-400">No matches</p>
          )}
          {results.map((e, i) => (
            <button
              key={e.id}
              onMouseMove={() => setActive(i)}
              onClick={() => run(e)}
              className={`w-full flex items-center gap-3 px-4 py-2 text-left text-sm transition-colors ${i === active ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300' : 'text-gray-700 dark:text-gray-300'}`}
            >
              {e.icon && <e.icon size={15} className="text-gray-400 flex-shrink-0" />}
              <span className="flex-1 truncate">{e.label}</span>
              <span className="text-[10px] uppercase tracking-wider text-gray-600 dark:text-gray-400 flex-shrink-0">{e.section}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
