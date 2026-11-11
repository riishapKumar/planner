import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PlannerProvider, usePlanner, SCHEMA_VERSION } from './context/PlannerContext';
import { TopNav } from './components/layout/TopNav';
import { Sidebar } from './components/layout/Sidebar';
import { BoardView } from './components/board/BoardView';
import { GanttView } from './components/gantt/GanttView';
import { ScheduleView } from './components/schedule/ScheduleView';
import { MyTasksView } from './components/dashboard/MyTasksView';
import { ArchivedView } from './components/archived/ArchivedView';
import { TaskDetail } from './components/task/TaskDetail';
import { MembersPanel } from './components/members/MembersPanel';
import { LabelsPanel } from './components/labels/LabelsPanel';
import { PrioritiesPanel } from './components/priorities/PrioritiesPanel';
import { PlanStats } from './components/stats/PlanStats';
import { ToastContainer } from './components/ui/Toast';
import { ShortcutsHelp } from './components/ui/ShortcutsHelp';
import { CommandPalette } from './components/ui/CommandPalette';
import { useToast } from './hooks/useToast';
import { useReminders } from './hooks/useReminders';
import { hasActiveOverlay } from './hooks/useEscapeClose';
import { generateId, makeTask, defaultPriorityId } from './utils/helpers';
import { BUCKET_COLORS, PLAN_COLORS } from './utils/colors';
import { downloadBackup, downloadRawBackup } from './utils/backup';
import { readSetting, writeSetting, removeSetting } from './utils/storage';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import {
  Plus, Sun, Moon, Users, Tag, Flag, BarChart2, Keyboard, LayoutGrid,
  GanttChartSquare, Calendar, CheckSquare, Archive, Undo2, Redo2, FileText,
} from 'lucide-react';

function AppInner() {
  const { state, dispatch, getBucketsForPlan, saveFailed, hasWorkspaceSnapshot, canEdit, canReset, ownership, recoveryRaw, storageProblem, pendingPredecessor, recoverInterruptedWorkspace, exportStoredWorkspace, recoveryCopies = [], dismissRecoveryCopy, getWorkspaceSnapshot, resetWorkspace } = usePlanner();
  const { currentView, currentPlanId } = state;
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [prioritiesOpen, setPrioritiesOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [remindersOn, setRemindersOn] = useState(false);
  const remindersLoadedRef = useRef(false);
  useEffect(() => {
    if (canEdit && !remindersLoadedRef.current) { remindersLoadedRef.current = true; setRemindersOn(readSetting('planner_reminders') === '1'); }
  }, [canEdit]);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [recoverConfirmOpen, setRecoverConfirmOpen] = useState(false);
  const [copyToDismiss, setCopyToDismiss] = useState(null);
  const [exportedCopyIds, setExportedCopyIds] = useState(() => new Set());
  const [dismissingCopyId, setDismissingCopyId] = useState(null);
  const [dismissCopyError, setDismissCopyError] = useState(null);
  const { toasts, addToast, removeToast } = useToast();

  const exportRecoveryCopy = (copy) => {
    try {
      if (copy.snapshot) downloadBackup(copy.snapshot, SCHEMA_VERSION);
      else downloadRawBackup(copy.raw);
      setExportedCopyIds(previous => new Set(previous).add(copy.id));
    } catch {
      addToast('The backup could not be downloaded. Try exporting it again.', 'error');
    }
  };
  const dismissCopy = async (id) => {
    setCopyToDismiss(null);
    setDismissCopyError(null);
    setDismissingCopyId(id);
    try {
      if (await dismissRecoveryCopy(id) === false) throw new Error('Dismissal was not saved.');
    } catch {
      setDismissCopyError('This copy could not be dismissed. Try again.');
    } finally {
      setDismissingCopyId(null);
    }
  };

  // A full-width inert drawer still paints over the read-only notice/export on
  // phones. Ownership release has already captured its draft synchronously;
  // close the cached editor so the read-only recovery controls stay readable.
  useEffect(() => {
    if (!canEdit) {
      setSelectedTaskId(null); setMembersOpen(false); setStatsOpen(false);
      setMobileSidebarOpen(false); setShortcutsOpen(false); setLabelsOpen(false);
      setPrioritiesOpen(false); setPaletteOpen(false);
    }
  }, [canEdit]);

  useReminders(state.tasks, state.plans, remindersOn && canEdit);

  const toggleReminders = useCallback(async () => {
    if (remindersOn) {
      const stored = writeSetting('planner_reminders', '0');
      setRemindersOn(false);
      addToast(stored ? 'Daily reminders turned off' : 'Daily reminders turned off for this tab; browser storage is unavailable', 'info');
      return;
    }
    if (typeof Notification === 'undefined') {
      addToast('Notifications are not supported in this browser', 'error');
      return;
    }
    let permission;
    try { permission = await Notification.requestPermission(); }
    catch { addToast('Notification permission is unavailable', 'error'); return; }
    if (permission === 'granted') {
      const stored = writeSetting('planner_reminders', '1');
      removeSetting('planner_reminded_on'); // allow an immediate first summary
      setRemindersOn(true);
      addToast(stored ? "Daily reminders on — you'll get a summary of overdue and due-today tasks" : 'Daily reminders on for this tab; browser storage is unavailable', stored ? 'success' : 'info');
    } else {
      addToast('Notification permission was denied', 'error');
    }
  }, [remindersOn, addToast]);

  // Shared create helpers (used by keyboard shortcuts and the command palette).
  const createBucket = useCallback(() => {
    if (!currentPlanId) return;
    const buckets = getBucketsForPlan(currentPlanId);
    const id = generateId();
    const color = BUCKET_COLORS[buckets.length % BUCKET_COLORS.length];
    dispatch({ type: 'CREATE_BUCKET', payload: { id, planId: currentPlanId, name: 'New Bucket', color, order: buckets.length } });
    addToast('Bucket created', 'success');
  }, [currentPlanId, getBucketsForPlan, dispatch, addToast]);

  const createTaskInFirstBucket = useCallback(() => {
    if (!currentPlanId) return;
    const buckets = getBucketsForPlan(currentPlanId);
    if (buckets.length === 0) { addToast('Add a bucket first', 'info'); return; }
    const tasks = Object.values(state.tasks).filter(t => t.bucketId === buckets[0].id);
    const id = generateId();
    dispatch({
      type: 'CREATE_TASK',
      payload: makeTask({
        id, planId: currentPlanId, bucketId: buckets[0].id, title: 'New Task',
        priority: defaultPriorityId(state.priorities), order: tasks.length,
      }),
    });
    addToast('Task created — click to edit', 'success');
    setSelectedTaskId(id);
  }, [currentPlanId, getBucketsForPlan, state.tasks, state.priorities, dispatch, addToast]);

  const createPlan = useCallback(() => {
    const id = generateId();
    dispatch({ type: 'CREATE_PLAN', payload: { id, name: 'New Plan', description: '', color: PLAN_COLORS[0].value, createdAt: new Date().toISOString() } });
    addToast('Plan created', 'success');
  }, [dispatch, addToast]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handler = (e) => {
      if (!canEdit || e.defaultPrevented) return;
      const tag = document.activeElement?.tagName;
      const editing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
      const paletteShortcut = (e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey);

      // A modal/picker owns its keyboard interaction. In particular N must not
      // replace the task currently named by an open deletion confirmation.
      // Ctrl/Cmd+K still toggles the palette closed when it owns the overlay.
      if (hasActiveOverlay()) {
        if (paletteShortcut) {
          e.preventDefault();
          if (paletteOpen) setPaletteOpen(false);
        }
        return;
      }

      if (paletteShortcut) {
        e.preventDefault();
        setPaletteOpen(o => !o);
        return;
      }

      // Escape is handled per-overlay via useEscapeClose (topmost-only), not here.

      if (!editing) {
        if (e.key === '?') {
          e.preventDefault();
          setShortcutsOpen(o => !o);
          return;
        }
        if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          dispatch({ type: e.shiftKey ? 'REDO' : 'UNDO' });
          return;
        }
        // Plain-key shortcuts must not hijack browser chords (Ctrl+N = new
        // window, Ctrl+B = bookmarks, Alt combos = menus).
        const plainKey = !e.ctrlKey && !e.metaKey && !e.altKey;
        if (plainKey && (e.key === 'n' || e.key === 'N')) {
          e.preventDefault();
          if (currentPlanId && currentView === 'board') createTaskInFirstBucket();
        }
        if (plainKey && (e.key === 'b' || e.key === 'B')) {
          e.preventDefault();
          if (currentPlanId && currentView === 'board') createBucket();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [currentPlanId, currentView, dispatch, createTaskInFirstBucket, createBucket, canEdit, paletteOpen]);

  const handleTaskClick = useCallback((task) => {
    setSelectedTaskId(task.id);
  }, []);

  const toast = useCallback((msg, type = 'success') => {
    addToast(msg, type);
  }, [addToast]);

  // ── URL deep-linking ──────────────────────────────────────────────────
  // Keep a live ref to state so the hashchange listener (registered once) reads
  // current values rather than a stale closure.
  const stateRef = useRef(state);
  // Synced after commit, not during render. Both readers (the hashchange
  // listener and palette commands) run from user events, so the ref is current.
  useEffect(() => { stateRef.current = state; });

  // Memoized on exactly the values it reads, so the state → hash effect below
  // can depend on it honestly instead of omitting it.
  const buildHash = useCallback(() => {
    if (currentView === 'mytasks') return '#/my-tasks';
    if (currentView === 'archived') return '#/archived';
    if (currentPlanId) {
      const v = ['board', 'gantt', 'schedule'].includes(currentView) ? currentView : 'board';
      return `#/plan/${currentPlanId}/${v}${selectedTaskId ? `/task/${selectedTaskId}` : ''}`;
    }
    return '#/';
  }, [currentView, currentPlanId, selectedTaskId]);

  // Hash → app state (on load + browser back/forward).
  useEffect(() => {
    if (!canEdit) return;
    const apply = () => {
      const s = stateRef.current;
      const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
      if (parts[0] === 'my-tasks') {
        if (s.currentView !== 'mytasks') dispatch({ type: 'SET_VIEW', payload: 'mytasks' });
        setSelectedTaskId(null);
      } else if (parts[0] === 'archived') {
        if (s.currentView !== 'archived') dispatch({ type: 'SET_VIEW', payload: 'archived' });
        setSelectedTaskId(null);
      } else if (parts[0] === 'plan' && s.plans[parts[1]]) {
        const planChanged = s.currentPlanId !== parts[1];
        if (planChanged) dispatch({ type: 'SET_CURRENT_PLAN', payload: parts[1] });
        const v = ['board', 'gantt', 'schedule'].includes(parts[2]) ? parts[2] : 'board';
        // SET_CURRENT_PLAN resets the view to 'board', so compare against the
        // view the app will actually have — not the pre-dispatch snapshot —
        // or deep links like #/plan/X/gantt land on the board.
        const effectiveView = planChanged ? 'board' : s.currentView;
        if (effectiveView !== v) dispatch({ type: 'SET_VIEW', payload: v });
        setSelectedTaskId(parts[3] === 'task' && s.tasks[parts[4]] ? parts[4] : null);
      }
    };
    window.addEventListener('hashchange', apply);
    if (window.location.hash && window.location.hash !== '#/') apply();
    return () => window.removeEventListener('hashchange', apply);
  }, [dispatch, canEdit]);

  // App state → hash. Skip the first run when a deep link is already present so
  // the hash → state effect can consume it.
  const firstHashWrite = useRef(true);
  useEffect(() => {
    if (!canEdit) { firstHashWrite.current = true; return; }
    if (firstHashWrite.current) {
      firstHashWrite.current = false;
      if (window.location.hash && window.location.hash !== '#/') return;
    }
    const target = buildHash();
    if (window.location.hash !== target) window.location.hash = target;
  }, [buildHash, canEdit]);

  // Command palette entries.
  const paletteEntries = useMemo(() => {
    const list = [];
    list.push({ id: 'nav-mytasks', section: 'Go to', label: 'My Tasks', icon: CheckSquare, keywords: 'view', run: () => dispatch({ type: 'SET_VIEW', payload: 'mytasks' }) });
    list.push({ id: 'nav-archived', section: 'Go to', label: 'Archived', icon: Archive, keywords: 'view', run: () => dispatch({ type: 'SET_VIEW', payload: 'archived' }) });
    if (currentPlanId) {
      list.push({ id: 'nav-board', section: 'Go to', label: 'Board', icon: LayoutGrid, run: () => dispatch({ type: 'SET_VIEW', payload: 'board' }) });
      list.push({ id: 'nav-gantt', section: 'Go to', label: 'Gantt', icon: GanttChartSquare, run: () => dispatch({ type: 'SET_VIEW', payload: 'gantt' }) });
      list.push({ id: 'nav-schedule', section: 'Go to', label: 'Schedule', icon: Calendar, run: () => dispatch({ type: 'SET_VIEW', payload: 'schedule' }) });
      list.push({ id: 'cmd-newtask', section: 'Command', label: 'New task', icon: Plus, keywords: 'create add', run: createTaskInFirstBucket });
      list.push({ id: 'cmd-newbucket', section: 'Command', label: 'New bucket', icon: Plus, keywords: 'create add column', run: createBucket });
      list.push({ id: 'cmd-stats', section: 'Command', label: 'Plan stats', icon: BarChart2, run: () => setStatsOpen(true) });
    }
    list.push({ id: 'cmd-newplan', section: 'Command', label: 'New plan', icon: FileText, keywords: 'create add', run: createPlan });
    list.push({ id: 'cmd-dark', section: 'Command', label: state.darkMode ? 'Switch to light mode' : 'Switch to dark mode', icon: state.darkMode ? Sun : Moon, keywords: 'theme dark light', run: () => dispatch({ type: 'TOGGLE_DARK' }) });
    list.push({ id: 'cmd-undo', section: 'Command', label: 'Undo', icon: Undo2, run: () => dispatch({ type: 'UNDO' }) });
    list.push({ id: 'cmd-redo', section: 'Command', label: 'Redo', icon: Redo2, run: () => dispatch({ type: 'REDO' }) });
    list.push({ id: 'cmd-members', section: 'Command', label: 'Manage members', icon: Users, run: () => setMembersOpen(true) });
    list.push({ id: 'cmd-labels', section: 'Command', label: 'Manage labels', icon: Tag, run: () => setLabelsOpen(true) });
    list.push({ id: 'cmd-priorities', section: 'Command', label: 'Manage priorities', icon: Flag, run: () => setPrioritiesOpen(true) });
    list.push({ id: 'cmd-shortcuts', section: 'Command', label: 'Keyboard shortcuts', icon: Keyboard, run: () => setShortcutsOpen(true) });
    Object.values(state.plans).filter(p => !p.archived).forEach(p => {
      list.push({ id: 'plan-' + p.id, section: 'Plan', label: p.name, icon: FileText, keywords: 'open switch', run: () => dispatch({ type: 'SET_CURRENT_PLAN', payload: p.id }) });
    });
    // Skip tasks whose plan is archived (jumping there would strand the user
    // on a plan the sidebar no longer shows), and don't reset the current plan
    // (SET_CURRENT_PLAN wipes view + filters) when the task is already on it.
    Object.values(state.tasks).filter(t => !t.archived && !state.plans[t.planId]?.archived).forEach(t => {
      const plan = state.plans[t.planId];
      list.push({ id: 'task-' + t.id, section: 'Task', label: t.title, keywords: plan ? plan.name : '', run: () => {
        // currentPlanId is a dependency of this memo, so it's already current —
        // the ref was redundant here (it's still needed by the hashchange
        // listener below, which is registered once and would go stale).
        if (t.planId !== currentPlanId) dispatch({ type: 'SET_CURRENT_PLAN', payload: t.planId });
        setSelectedTaskId(t.id);
      } });
    });
    return list;
    // Depend on the slices the entries actually read — depending on `state`
    // rebuilt every entry object + closure on EVERY dispatch (each keystroke).
  }, [state.plans, state.tasks, state.darkMode, currentPlanId, createTaskInFirstBucket, createBucket, createPlan, dispatch]);

  return (
    <div className="flex flex-col h-screen bg-gray-50 dark:bg-gray-950 overflow-hidden">
      {!canEdit && ownership !== 'writer' && (
        <div role="status" aria-label="Read-only workspace" className="flex-shrink-0 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 border-b border-amber-300 dark:border-amber-700 p-3 text-sm">
          <p>{ownership === 'pending' ? 'Checking workspace ownership and saved data. Editing is unavailable until both are verified.' : ownership === 'readonly' ? 'Read-only workspace. Another tab is editing. This tab will load the latest saved workspace when editing becomes available.' : ownership === 'recovering' ? 'Read-only workspace. The previous tab has not confirmed its final edits.' : storageProblem ? 'Read-only workspace. Saved data could not be verified.' : 'Read-only workspace. Safe browser coordination is unavailable. Use a browser with Web Locks on localhost or HTTPS to edit.'}</p>
          {hasWorkspaceSnapshot && <button onClick={() => downloadBackup(getWorkspaceSnapshot(), SCHEMA_VERSION)} className="mt-2 underline font-semibold">Export workspace backup</button>}
          <button onClick={() => { const raw = readSetting('planner_v1'); if (raw !== null) downloadRawBackup(raw); else toast('Legacy raw data is unavailable.', 'error'); }} className="mt-2 ml-4 underline font-semibold">Export legacy raw data</button>
        </div>
      )}
      {storageProblem && (
        <div role="alert" aria-label="Workspace storage needs attention" className="flex-shrink-0 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 border-b border-amber-300 dark:border-amber-700 p-3 text-sm">
          <p>{storageProblem}</p>
          <div className="flex flex-wrap gap-4 mt-2">
            {hasWorkspaceSnapshot && <button onClick={() => downloadBackup(getWorkspaceSnapshot(), SCHEMA_VERSION)} className="underline font-semibold">Export in-memory workspace</button>}
            <button onClick={async () => { try { downloadRawBackup(JSON.stringify(await exportStoredWorkspace(), null, 2)); } catch { toast('Stored data is unavailable. Your in-memory export remains available.', 'error'); } }} className="underline font-semibold">Export stored recovery data</button>
            {pendingPredecessor && <button onClick={() => setRecoverConfirmOpen(true)} disabled={!canReset} className="underline font-semibold disabled:opacity-50">Recover last saved workspace</button>}
            {!pendingPredecessor && recoveryRaw === null && canReset && <button onClick={() => setResetConfirmOpen(true)} className="underline font-semibold">Reset workspace</button>}
          </div>
        </div>
      )}
      {recoveryRaw !== null && (
        <div role="alert" className="flex-shrink-0 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 p-3 text-sm">
          <p>The stored workspace could not be read. Its original data has not been replaced. Export the raw backup before choosing whether to reset.</p>
          <div className="flex flex-wrap gap-4 mt-2">
            <button onClick={() => downloadRawBackup(recoveryRaw)} className="underline font-semibold">Export raw stored data</button>
            <button onClick={() => setResetConfirmOpen(true)} disabled={!canReset} className="underline font-semibold disabled:opacity-50">Reset unreadable workspace</button>
          </div>
        </div>
      )}
      {saveFailed && (
        <div role="alert" className="flex-shrink-0 bg-red-700 text-white text-sm px-4 py-2 text-center">
          {hasWorkspaceSnapshot ? <>Changes aren&apos;t being saved — browser storage is full or unavailable. Export a backup now to avoid losing work.
          <button onClick={() => downloadBackup(getWorkspaceSnapshot(), SCHEMA_VERSION)} className="underline font-semibold ml-2">Export current workspace</button></> : <>No workspace has been loaded. Stored data is unavailable; use the raw recovery exports or reload.</>}
        </div>
      )}
      {recoveryCopies.length > 0 && (
        <section aria-label="Earlier workspace copies" className="flex-shrink-0 max-h-48 overflow-y-auto bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 border-b border-amber-300 dark:border-amber-700 text-sm px-4 py-3">
          <h2 className="font-semibold">Earlier workspace copies</h2>
          <p>Your current workspace is unchanged. Export a copy to keep it, or dismiss it if you no longer need it.</p>
          <ul className="mt-2 space-y-2">
            {recoveryCopies.map((copy, index) => <li key={copy.id} className="flex flex-wrap items-center gap-4">
              <button onClick={() => exportRecoveryCopy(copy)} className="font-semibold underline">Export copy {index + 1}</button>
              <button onClick={() => exportedCopyIds.has(copy.id) ? void dismissCopy(copy.id) : setCopyToDismiss(copy)} disabled={dismissingCopyId !== null} className="underline disabled:opacity-50">{dismissingCopyId === copy.id ? 'Dismissing copy…' : `Dismiss copy ${index + 1}`}</button>
              {!copy.durable && <span className="text-xs">Only in this tab. Export it before closing.</span>}
            </li>)}
          </ul>
          {dismissCopyError && <p role="alert" className="mt-2">{dismissCopyError}</p>}
        </section>
      )}
      {hasWorkspaceSnapshot ? <div {...(!canEdit ? { inert: '' } : {})} className="flex flex-col flex-1 min-h-0">
      <TopNav onMembersOpen={() => setMembersOpen(true)} onStatsOpen={() => setStatsOpen(true)} onMenuClick={() => setMobileSidebarOpen(true)} onShortcutsOpen={() => setShortcutsOpen(true)} onLabelsOpen={() => setLabelsOpen(true)} onPrioritiesOpen={() => setPrioritiesOpen(true)} remindersOn={remindersOn} onToggleReminders={toggleReminders} toast={toast} />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar toast={toast} mobileOpen={canEdit && mobileSidebarOpen} onClose={() => setMobileSidebarOpen(false)} />

        <main className="flex-1 overflow-hidden bg-white dark:bg-gray-900">
          {currentView === 'mytasks' ? (
            <MyTasksView onTaskClick={handleTaskClick} />
          ) : currentView === 'archived' ? (
            <ArchivedView toast={toast} />
          ) : currentView === 'gantt' && currentPlanId ? (
            <GanttView onTaskClick={handleTaskClick} taskDetailOpen={!!selectedTaskId} />
          ) : currentView === 'schedule' && currentPlanId ? (
            <ScheduleView onTaskClick={handleTaskClick} taskDetailOpen={!!selectedTaskId} />
          ) : (
            <BoardView onTaskClick={handleTaskClick} toast={toast} />
          )}
        </main>
      </div>

      {/* Task detail */}
      {canEdit && selectedTaskId && (
        <TaskDetail taskId={selectedTaskId} onClose={() => setSelectedTaskId(null)} toast={toast} />
      )}

      {/* Modals */}
      {canEdit && <>
      <MembersPanel open={membersOpen} onClose={() => setMembersOpen(false)} toast={toast} />
      <LabelsPanel open={labelsOpen} onClose={() => setLabelsOpen(false)} toast={toast} />
      <PrioritiesPanel open={prioritiesOpen} onClose={() => setPrioritiesOpen(false)} toast={toast} />
      <PlanStats open={statsOpen} onClose={() => setStatsOpen(false)} />
      <ShortcutsHelp open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} entries={paletteEntries} />
      </>}
      </div> : <div role="status" aria-label="Workspace not loaded" className="flex-1 grid place-items-center p-6 text-center text-gray-600 dark:text-gray-300"><p>Waiting for a verified saved workspace. No example data has been loaded.</p></div>}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
      <ConfirmDialog open={copyToDismiss !== null} onClose={() => setCopyToDismiss(null)} onConfirm={() => { void dismissCopy(copyToDismiss.id); }} title="Dismiss this workspace copy?" message={`This removes the copy ${copyToDismiss?.durable ? 'saved in Planner' : 'from this tab'}. Your current workspace will not change. Export this copy first if you may need it.`} confirmLabel="Dismiss copy" />
      <ConfirmDialog open={recoverConfirmOpen} onClose={() => setRecoverConfirmOpen(false)} onConfirm={async () => { await recoverInterruptedWorkspace(); setRecoverConfirmOpen(false); }} title="Recover last saved workspace?" message="The previous tab did not confirm its final edits. Continue from the durable saved workspace? Available checkpoints are retained separately for export, and later final edits will never overwrite this workspace." confirmLabel="Recover saved workspace" />
      <ConfirmDialog open={resetConfirmOpen} onClose={() => setResetConfirmOpen(false)} onConfirm={async () => { await resetWorkspace(); setResetConfirmOpen(false); }} title="Reset unreadable workspace?" message="This replaces the unreadable workspace with example data. Export the raw stored data first if you may need it. This cannot be undone." confirmLabel="Reset workspace" />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PlannerProvider>
        <AppInner />
      </PlannerProvider>
    </ErrorBoundary>
  );
}
