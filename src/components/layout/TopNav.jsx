import { useState, useRef, useEffect } from 'react';
import { Search, Moon, Sun, Users, BarChart2, X, Menu, Undo2, Redo2, Download, Upload, MoreHorizontal, Keyboard, Tag, Flag, Bell, BellOff } from 'lucide-react';
import { usePlanner, validateState, migrate, SCHEMA_VERSION } from '../../context/PlannerContext';
import { Avatar } from '../ui/Avatar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { downloadBackup } from '../../utils/backup';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { hasActiveOverlay, useEscapeClose } from '../../hooks/useEscapeClose';

export function TopNav({ onMembersOpen, onStatsOpen, onMenuClick, onShortcutsOpen, onLabelsOpen, onPrioritiesOpen, remindersOn, onToggleReminders, toast }) {
  const { state, dispatch, canUndo, canRedo, getPlanStats, getWorkspaceSnapshot } = usePlanner();
  const { darkMode, currentPlanId, plans, currentView } = state;
  const [searchFocused, setSearchFocused] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState(null);
  const searchRef = useRef(null);
  const fileRef = useRef(null);
  const overflowButtonRef = useRef(null);
  const overflowRef = useOutsideClick(() => setOverflowOpen(false), overflowOpen);
  const closeOverflow = () => {
    setOverflowOpen(false);
    // Menu actions are removed before a newly opened dialog captures focus.
    // Give that dialog a stable return target rather than a detached item.
    overflowButtonRef.current?.focus();
  };
  useEscapeClose(overflowOpen, closeOverflow);

  // The input renders from a local draft and the SET_FILTER dispatch is
  // debounced — dispatching per keystroke re-renders every context consumer.
  const [searchDraft, setSearchDraft] = useState(state.filters.search);
  const searchDebounceRef = useRef(null);
  useEffect(() => { setSearchDraft(state.filters.search); }, [state.filters.search]);
  useEffect(() => () => clearTimeout(searchDebounceRef.current), []);
  const onSearchChange = (v) => {
    setSearchDraft(v);
    clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => dispatch({ type: 'SET_FILTER', payload: { search: v } }), 200);
  };
  const clearSearch = () => {
    clearTimeout(searchDebounceRef.current);
    setSearchDraft('');
    dispatch({ type: 'SET_FILTER', payload: { search: '' } });
  };

  const currentPlan = currentPlanId ? plans[currentPlanId] : null;

  useEffect(() => {
    // Ctrl/Cmd+/ focuses the search box. (Ctrl/Cmd+K opens the command palette,
    // handled globally in App.)
    const handler = (e) => {
      if (e.key === '/' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (hasActiveOverlay()) return;
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const stats = currentPlanId ? getPlanStats(currentPlanId) : null;

  const handleExport = () => {
    downloadBackup(getWorkspaceSnapshot(), SCHEMA_VERSION);
    closeOverflow();
  };

  const handleFileSelect = async (e) => {
    const file = e.target.files[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    let wrapper;
    try {
      const text = await file.text();
      wrapper = JSON.parse(text);
    } catch {
      toast("Couldn't read that file.", 'error');
      return;
    }
    // Run older backup files through the same migration path as localStorage
    // loads, so pre-v2 exports stay restorable. migrate() returns null rather
    // than throwing on a malformed wrapper, but this stays wrapped: a bad
    // import must always surface as a toast, never an unhandled error.
    let migrated;
    try {
      // Single reference instant for the whole repair, same as the load path.
      migrated = migrate(wrapper, { now: new Date().toISOString() });
    } catch {
      migrated = null;
    }
    if (!migrated) {
      toast("That file isn't a valid planner backup.", 'error');
      return;
    }
    if (!validateState(migrated)) {
      toast("That file isn't a valid planner backup.", 'error');
      return;
    }
    setPendingImport(migrated);
    setImportConfirmOpen(true);
    setOverflowOpen(false);
  };

  const handleImportConfirm = () => {
    dispatch({ type: 'IMPORT_STATE', payload: pendingImport });
    toast('Workspace imported successfully', 'success');
    setImportConfirmOpen(false);
    setPendingImport(null);
  };

  return (
    <header className="h-14 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center px-4 gap-3 flex-shrink-0 z-30">
      {/* Logo + Toggle */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <button onClick={e => { e.currentTarget.focus(); onMenuClick(); }} aria-label="Open menu" className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 lg:hidden transition-colors">
          <Menu size={18} />
        </button>
        <div className="flex items-center gap-2 select-none">
          <div className="w-7 h-7 bg-gradient-to-br from-blue-600 to-violet-600 rounded-lg flex items-center justify-center">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <rect x="1" y="1" width="5" height="5" rx="1" fill="white" opacity="0.9"/>
              <rect x="8" y="1" width="5" height="5" rx="1" fill="white" opacity="0.6"/>
              <rect x="1" y="8" width="5" height="5" rx="1" fill="white" opacity="0.6"/>
              <rect x="8" y="8" width="5" height="5" rx="1" fill="white" opacity="0.9"/>
            </svg>
          </div>
          <span className="text-base font-bold text-gray-900 dark:text-white hidden sm:block">Planner</span>
        </div>
      </div>

      {/* Plan name + stats */}
      {currentPlan && currentView !== 'mytasks' && (
        <div className="flex items-center gap-3 hidden lg:flex ml-2">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: currentPlan.color }} />
            <span className="text-sm font-semibold text-gray-800 dark:text-gray-200 max-w-48 truncate">{currentPlan.name}</span>
          </div>
          {stats && (
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 text-xs bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded-full">{stats.total} tasks</span>
              {stats.overdue > 0 && (
                <span className="px-2 py-0.5 text-xs bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300 rounded-full">{stats.overdue} overdue</span>
              )}
              <span className="px-2 py-0.5 text-xs bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full">{stats.pct}% done</span>
            </div>
          )}
        </div>
      )}

      {/* Search */}
      <div className="flex-1 min-w-0 sm:min-w-[8rem] max-w-md mx-auto relative">
        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-all ${searchFocused ? 'border-blue-400 bg-white dark:bg-gray-800 shadow-sm' : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50'}`}>
          <Search size={14} className="text-gray-400 flex-shrink-0" />
          <input
            ref={searchRef}
            value={searchDraft}
            onChange={e => onSearchChange(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Search tasks… (⌘K for commands)"
            aria-label="Search tasks"
            className="flex-1 text-sm bg-transparent outline-none text-gray-700 dark:text-gray-300 placeholder-gray-500 dark:placeholder-gray-400 min-w-0"
          />
          {searchDraft && (
            <button onClick={clearSearch} aria-label="Clear search" className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 flex-shrink-0">
        {/* Undo / Redo (header on >=sm; in the overflow menu on mobile) */}
        <button
          onClick={() => dispatch({ type: 'UNDO' })}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
          className="hidden sm:inline-flex p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <Undo2 size={16} />
        </button>
        <button
          onClick={() => dispatch({ type: 'REDO' })}
          disabled={!canRedo}
          title="Redo (Ctrl+Shift+Z)"
          aria-label="Redo"
          className="hidden sm:inline-flex p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        >
          <Redo2 size={16} />
        </button>

        {/* Divider */}
        <div className="hidden sm:block w-px h-5 bg-gray-200 dark:bg-gray-700 mx-1" />

        {currentPlan && currentView !== 'mytasks' && (
          <button onClick={onStatsOpen} className="hidden sm:inline-flex p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors" title="Plan stats" aria-label="Plan stats">
            <BarChart2 size={18} />
          </button>
        )}
        <button onClick={onMembersOpen} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors" title="Members" aria-label="Team members">
          <Users size={18} />
        </button>
        <button onClick={() => dispatch({ type: 'TOGGLE_DARK' })} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors" title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>
          {darkMode ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        {/* Export / Import overflow */}
        <div className="relative" ref={overflowRef}>
          <button
            ref={overflowButtonRef}
            onClick={() => setOverflowOpen(o => !o)}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
            title="More options"
            aria-label="More options"
            aria-haspopup="menu"
            aria-expanded={overflowOpen}
          >
            <MoreHorizontal size={18} />
          </button>
          {overflowOpen && (
            <div className="absolute right-0 top-10 z-50 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 py-1 min-w-56 animate-fade-in">
              {/* Mobile-only: actions that live in the header on larger screens */}
              <div className="sm:hidden">
                <button onClick={() => { dispatch({ type: 'UNDO' }); closeOverflow(); }} disabled={!canUndo} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  <Undo2 size={14} className="text-gray-400" /> Undo
                </button>
                <button onClick={() => { dispatch({ type: 'REDO' }); closeOverflow(); }} disabled={!canRedo} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  <Redo2 size={14} className="text-gray-400" /> Redo
                </button>
                {currentPlan && currentView !== 'mytasks' && (
                  <button onClick={() => { onStatsOpen(); closeOverflow(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                    <BarChart2 size={14} className="text-gray-400" /> Plan stats
                  </button>
                )}
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
              </div>
              <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Workspace</p>
              <button onClick={handleExport} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                <Download size={14} className="text-gray-400" /> Export workspace
              </button>
              <button onClick={() => { fileRef.current?.click(); closeOverflow(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                <Upload size={14} className="text-gray-400" /> Import workspace (replace)
              </button>
              <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
              <button onClick={() => { onLabelsOpen(); closeOverflow(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                <Tag size={14} className="text-gray-400" /> Manage labels
              </button>
              <button onClick={() => { onPrioritiesOpen(); closeOverflow(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                <Flag size={14} className="text-gray-400" /> Manage priorities
              </button>
              <button onClick={() => { onToggleReminders(); closeOverflow(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                {remindersOn ? <BellOff size={14} className="text-gray-400" /> : <Bell size={14} className="text-gray-400" />}
                {remindersOn ? 'Disable daily reminders' : 'Enable daily reminders'}
              </button>
              <button onClick={() => { onShortcutsOpen(); closeOverflow(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                <Keyboard size={14} className="text-gray-400" /> Keyboard shortcuts
              </button>
            </div>
          )}
        </div>

        <input ref={fileRef} type="file" accept=".json" aria-label="Import workspace backup file" className="hidden" onChange={handleFileSelect} />

        <Avatar name="Me" color="#6366f1" size="sm" className="hidden sm:block ml-1 cursor-pointer hover:opacity-90 transition-opacity" />
      </div>

      <ConfirmDialog
        open={importConfirmOpen}
        onClose={() => { setImportConfirmOpen(false); setPendingImport(null); }}
        onConfirm={handleImportConfirm}
        title="Replace workspace?"
        message="Importing will replace your current workspace. You can undo this with Ctrl+Z. Continue?"
        confirmLabel="Import"
        danger={false}
      />
    </header>
  );
}
