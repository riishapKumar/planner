import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  DndContext, DragOverlay, PointerSensor, KeyboardSensor, useSensor, useSensors,
  closestCorners,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, horizontalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { Plus, Filter, FilterX, X, LayoutGrid, Download, FilePlus, ArrowDownWideNarrow, CheckCircle2, Archive, Trash2, MoreHorizontal, Check } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { generateId } from '../../utils/helpers';
import { today, toISODate } from '../../utils/dates';
import { BUCKET_COLORS, PLAN_COLORS, safeColor } from '../../utils/colors';
import { buildPlanBundle, downloadPlanBundle, validatePlanBundle, transformPlanBundle } from '../../utils/planTransfer';
import { BucketColumn } from './BucketColumn';
import { TaskCardOverlay } from './TaskCard';
import { ViewSwitcher } from '../ui/ViewSwitcher';
import { MemberPicker } from '../ui/MemberPicker';
import { EmptyState } from '../ui/EmptyState';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DatePicker } from '../ui/DatePicker';
import { useEscapeClose } from '../../hooks/useEscapeClose';

// One-click filter presets. Defined at module scope so the clock is read when a
// preset is CLICKED rather than while the panel renders — reading it during
// render is impure, and it was also subtly wrong: a panel opened before
// midnight would apply yesterday's dates when clicked after it.
const PRESET_BASE = { search: '', priorities: [], assigneeIds: [], labelIds: [], dueDateStart: null, dueDateEnd: null, completionStatus: 'all' };
const DAY_MS = 864e5;

function buildPresets(topPriorityId) {
  return [
    { label: 'Overdue', build: () => ({ ...PRESET_BASE, completionStatus: 'incomplete', dueDateEnd: toISODate(new Date(Date.now() - DAY_MS)) }) },
    { label: 'Due this week', build: () => ({ ...PRESET_BASE, completionStatus: 'incomplete', dueDateStart: today(), dueDateEnd: toISODate(new Date(Date.now() + 7 * DAY_MS)) }) },
    { label: 'Unassigned', build: () => ({ ...PRESET_BASE, assigneeIds: [null] }) },
    ...(topPriorityId ? [{ label: 'High priority', build: () => ({ ...PRESET_BASE, priorities: [topPriorityId] }) }] : []),
  ];
}

function FilterPanel({ onClose }) {
  const { state, dispatch, getPriorities } = usePlanner();
  const { filters, members, labels } = state;

  const toggleArr = (key, val) => {
    const arr = filters[key] || [];
    dispatch({ type: 'SET_FILTER', payload: { [key]: arr.includes(val) ? arr.filter(x => x !== val) : [...arr, val] } });
  };

  const memberList = Object.values(members);
  const priorityList = getPriorities();
  const labelList = Object.values(labels);

  const presets = buildPresets(priorityList[0]?.id);

  return (
    <div className="absolute top-10 left-0 z-30 bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 p-4 w-72 animate-fade-in">
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">Filters</span>
        <button onClick={onClose} aria-label="Close filters" className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"><X size={14} /></button>
      </div>

      {/* Quick filters */}
      <div className="mb-4">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Quick filters</p>
        <div className="flex flex-wrap gap-1.5">
          {presets.map(p => (
            <button key={p.label} onClick={() => dispatch({ type: 'SET_FILTER', payload: p.build() })}
              className="px-2.5 py-1 rounded-full text-xs font-medium border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:border-blue-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Priority */}
      <div className="mb-4">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Priority</p>
        <div className="flex flex-wrap gap-1.5">
          {priorityList.map(p => {
            const sel = filters.priorities?.includes(p.id);
            return (
              <button key={p.id} onClick={() => toggleArr('priorities', p.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all ${sel ? 'ring-1 text-gray-800 dark:text-gray-100' : 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700'}`}
                style={sel ? { backgroundColor: safeColor(p.color) + '22', borderColor: safeColor(p.color) } : undefined}>
                {p.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Assignee */}
      {memberList.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Assignee</p>
          <MemberPicker
            members={members}
            selectedIds={(filters.assigneeIds || []).filter(Boolean)}
            onChange={(ids) => dispatch({ type: 'SET_FILTER', payload: {
              // Preserve the separate "unassigned" toggle, which lives in the
              // same array as a literal null.
              assigneeIds: filters.assigneeIds?.includes(null) ? [...ids, null] : ids,
            } })}
            allowUnassigned
            unassignedSelected={!!filters.assigneeIds?.includes(null)}
            onToggleUnassigned={() => toggleArr('assigneeIds', null)}
            label="Add person"
          />
        </div>
      )}

      {/* Labels */}
      {labelList.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Labels</p>
          <div className="flex flex-wrap gap-1.5">
            {labelList.map(l => (
              <button key={l.id} onClick={() => toggleArr('labelIds', l.id)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-all text-gray-800 dark:text-gray-100 ${filters.labelIds?.includes(l.id) ? 'ring-1 ring-offset-1' : 'opacity-70'}`}
                style={{ backgroundColor: filters.labelIds?.includes(l.id) ? safeColor(l.color) + '30' : 'transparent', borderColor: safeColor(l.color) }}>
                {l.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Due date range */}
      <div className="mb-4">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Due date</p>
        <div className="grid grid-cols-2 gap-2">
          <DatePicker value={filters.dueDateStart} onChange={v => dispatch({ type: 'SET_FILTER', payload: { dueDateStart: v } })} placeholder="From" />
          <DatePicker value={filters.dueDateEnd} onChange={v => dispatch({ type: 'SET_FILTER', payload: { dueDateEnd: v } })} placeholder="To" />
        </div>
      </div>

      {/* Status */}
      <div className="mb-4">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">Status</p>
        <div className="flex gap-1.5">
          {['all', 'incomplete', 'completed'].map(s => (
            <button key={s} onClick={() => dispatch({ type: 'SET_FILTER', payload: { completionStatus: s } })}
              className={`px-2.5 py-1 rounded-full text-xs font-medium capitalize border transition-all ${filters.completionStatus === s ? 'bg-blue-600 text-white border-blue-600' : 'bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700'}`}>
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
        <button onClick={() => { dispatch({ type: 'CLEAR_FILTERS' }); onClose(); }} className="w-full text-center text-sm text-red-700 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 font-medium py-1 transition-colors">
          Clear all filters
        </button>
      </div>
    </div>
  );
}

export function BoardView({ onTaskClick, toast }) {
  const { state, dispatch, getBucketsForPlan, getTasksForBucket, applyFilters, hasActiveFilters } = usePlanner();
  const { currentPlanId, plans } = state;
  const [filterOpen, setFilterOpen] = useState(false);
  const [activeTask, setActiveTask] = useState(null);
  const [sortBy, setSortBy] = useState('manual');
  const [boardMenuOpen, setBoardMenuOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const planFileRef = useRef(null);
  const filterButtonRef = useRef(null);
  const boardMenuButtonRef = useRef(null);
  const closeFilters = () => { setFilterOpen(false); filterButtonRef.current?.focus(); };
  const closeBoardMenu = () => { setBoardMenuOpen(false); boardMenuButtonRef.current?.focus(); };
  useEscapeClose(filterOpen, closeFilters);
  useEscapeClose(boardMenuOpen, closeBoardMenu);

  // Clear selection when switching plans.
  useEffect(() => { setSelectedIds(new Set()); }, [currentPlanId]);

  const selectionActive = selectedIds.size > 0;
  const toggleSelect = useCallback((id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);
  const clearSelection = () => setSelectedIds(new Set());

  const bulkApply = (fields, msg) => {
    dispatch({ type: 'BULK_UPDATE_TASKS', payload: { ids: [...selectedIds], fields } });
    toast(msg, 'success');
    clearSelection();
  };
  // Complete goes through the recurrence-aware action so bulk-completing a
  // recurring task spawns its next occurrence, same as single complete.
  const bulkComplete = () => {
    dispatch({ type: 'BULK_COMPLETE_TASKS', payload: { entries: [...selectedIds].map(id => ({ id, nextId: generateId() })) } });
    toast(`${selectedIds.size} task(s) completed`, 'success');
    clearSelection();
  };
  // Move assigns fresh order values appended to the target bucket — writing
  // only bucketId would leave source-bucket orders colliding with the target's.
  const bulkMove = (bucketId) => {
    const targetCount = (allTasksByBucket[bucketId] || []).length;
    dispatch({ type: 'REORDER_TASKS', payload: [...selectedIds].map((id, i) => ({ id, order: targetCount + i, bucketId })) });
    toast(`${selectedIds.size} task(s) moved`, 'success');
    clearSelection();
  };
  const bulkDelete = () => {
    dispatch({ type: 'BULK_DELETE_TASKS', payload: { ids: [...selectedIds] } });
    toast(`${selectedIds.size} task(s) deleted`, 'info');
    clearSelection();
    setBulkDeleteOpen(false);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const buckets = useMemo(() => getBucketsForPlan(currentPlanId), [getBucketsForPlan, currentPlanId]);
  const allTasksByBucket = useMemo(
    () => Object.fromEntries(buckets.map(b => [b.id, getTasksForBucket(b.id)])),
    [buckets, getTasksForBucket]);

  // Filter + sort each bucket ONCE per relevant change (previously recomputed
  // twice per bucket on every render — once for the empty-state count, once
  // for the columns).
  const filteredByBucket = useMemo(() => {
    const sortTasks = (tasks) => {
      if (sortBy === 'manual') return tasks;
      const arr = [...tasks];
      if (sortBy === 'priority') {
        const ord = (t) => state.priorities[t.priority]?.order ?? 999;
        arr.sort((a, b) => ord(a) - ord(b));
      } else if (sortBy === 'dueDate') {
        arr.sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99'));
      } else if (sortBy === 'title') {
        arr.sort((a, b) => a.title.localeCompare(b.title));
      }
      return arr;
    };
    return Object.fromEntries(buckets.map(b => [b.id, sortTasks(applyFilters(allTasksByBucket[b.id] || []))]));
  }, [buckets, allTasksByBucket, applyFilters, sortBy, state.priorities]);

  const getFilteredTasksForBucket = (bucketId) => filteredByBucket[bucketId] || [];

  // Selection deliberately survives filtering — the user picked those tasks, so
  // silently dropping them would be its own surprise. But bulk actions run on
  // the whole selection, so anything selected and no longer on screen has to be
  // disclosed: counted in the bar and named before a delete.
  const hiddenSelected = useMemo(() => {
    if (selectedIds.size === 0) return [];
    const visible = new Set();
    for (const list of Object.values(filteredByBucket)) for (const t of list) visible.add(t.id);
    return [...selectedIds].filter(id => !visible.has(id)).map(id => state.tasks[id]).filter(Boolean);
  }, [selectedIds, filteredByBucket, state.tasks]);

  // Name what the filter is hiding. A bare count would let a task the user
  // can't see be deleted without it ever appearing in the confirmation.
  const bulkDeleteMessage = (() => {
    const n = selectedIds.size;
    const base = `${n} task${n === 1 ? '' : 's'} will be permanently deleted. This can be undone with Ctrl+Z.`;
    if (hiddenSelected.length === 0) return base;
    const names = hiddenSelected.map(t => `"${t.title}"`).join(', ');
    return `${base} ${hiddenSelected.length} of them ${hiddenSelected.length === 1 ? 'is' : 'are'} hidden by the current filter: ${names}.`;
  })();

  const handleDragStart = ({ active }) => {
    if (active.data.current?.type === 'task') setActiveTask(active.data.current.task);
  };

  const handleDragEnd = ({ active, over }) => {
    setActiveTask(null);
    if (!over) return;

    const activeData = active.data.current;

    // Bucket reordering
    if (activeData?.type === 'bucket') {
      const overBucketId = over.data.current?.type === 'bucket' ? over.id : over.data.current?.task?.bucketId;
      if (!overBucketId || overBucketId === active.id) return;
      const oldIdx = buckets.findIndex(b => b.id === active.id);
      const newIdx = buckets.findIndex(b => b.id === overBucketId);
      if (oldIdx === -1 || newIdx === -1 || oldIdx === newIdx) return;
      const reordered = arrayMove(buckets, oldIdx, newIdx);
      dispatch({ type: 'REORDER_BUCKETS', payload: reordered.map(b => b.id) });
      toast('Bucket moved', 'success');
      return;
    }

    if (activeData?.type !== 'task') return;

    const taskId = active.id;
    const overData = over.data.current;

    let targetBucketId;

    if (overData?.type === 'task') {
      const overTask = overData.task;
      targetBucketId = overTask.bucketId;
      const bucketTasks = allTasksByBucket[targetBucketId] || [];

      if (overTask.bucketId === activeData.task.bucketId) {
        const oldIdx = bucketTasks.findIndex(t => t.id === taskId);
        const newIdx = bucketTasks.findIndex(t => t.id === over.id);
        if (oldIdx === newIdx) return;
        const reordered = arrayMove(bucketTasks, oldIdx, newIdx);
        dispatch({ type: 'REORDER_TASKS', payload: reordered.map((t, i) => ({ id: t.id, order: i, bucketId: t.bucketId })) });
        return;
      } else {
        const newBucketTasks = [...bucketTasks];
        const overIdx = newBucketTasks.findIndex(t => t.id === over.id);
        newBucketTasks.splice(overIdx, 0, { id: taskId });
        dispatch({ type: 'REORDER_TASKS', payload: [
          { id: taskId, order: overIdx, bucketId: targetBucketId },
          ...newBucketTasks.filter(t => t.id !== taskId).map((t, i) => ({ id: t.id, order: i >= overIdx ? i + 1 : i, bucketId: targetBucketId })),
        ]});
        toast('Task moved', 'success');
        return;
      }
    }

    if (overData?.type === 'bucket' || over.id !== active.id) {
      const overBucketId = overData?.type === 'bucket' ? over.id : overData?.task?.bucketId || over.id;
      if (overBucketId && overBucketId !== activeData.task.bucketId) {
        const bucketTasks = allTasksByBucket[overBucketId] || [];
        dispatch({ type: 'REORDER_TASKS', payload: [{ id: taskId, order: bucketTasks.length, bucketId: overBucketId }] });
        toast('Task moved', 'success');
      }
    }
  };

  const handleAddBucket = () => {
    const id = generateId();
    const color = BUCKET_COLORS[buckets.length % BUCKET_COLORS.length];
    dispatch({ type: 'CREATE_BUCKET', payload: { id, planId: currentPlanId, name: 'New Bucket', color, order: buckets.length } });
    toast('Bucket created', 'success');
  };

  const handleCreateFirstPlan = () => {
    dispatch({ type: 'CREATE_PLAN', payload: { id: generateId(), name: 'My First Plan', description: '', color: PLAN_COLORS[0].value, createdAt: new Date().toISOString() } });
    toast('Plan created', 'success');
  };

  const handleExportPlan = () => {
    downloadPlanBundle(buildPlanBundle(state, currentPlanId), plans[currentPlanId].name);
    toast('Plan exported', 'success');
  };

  const handleImportPlan = async (e) => {
    const file = e.target.files[0];
    if (planFileRef.current) planFileRef.current.value = '';
    if (!file) return;
    let bundle;
    try {
      bundle = JSON.parse(await file.text());
    } catch {
      toast("Couldn't read that file.", 'error');
      return;
    }
    if (!validatePlanBundle(bundle)) {
      toast("That file isn't a valid plan export.", 'error');
      return;
    }
    const transformed = transformPlanBundle(bundle, generateId);
    dispatch({ type: 'IMPORT_PLAN', payload: transformed });
    toast(`Imported "${transformed.plan.name}" as a new plan`, 'success');
  };

  const activeFilters = hasActiveFilters();
  const totalFiltered = buckets.reduce((n, b) => n + getFilteredTasksForBucket(b.id).length, 0);
  const filterCount = [
    ...(state.filters.priorities || []),
    ...(state.filters.assigneeIds || []),
    ...(state.filters.labelIds || []),
    ...(state.filters.completionStatus !== 'all' ? [1] : []),
    ...(state.filters.dueDateStart ? [1] : []),
    ...(state.filters.dueDateEnd ? [1] : []),
  ].length;

  if (!currentPlanId || !plans[currentPlanId]) {
    const noPlans = Object.keys(plans).length === 0;
    return (
      <div className="flex-1 flex items-center justify-center">
        {noPlans ? (
          <EmptyState
            icon={LayoutGrid}
            title="Welcome to Planner"
            description="Create your first plan to start organizing work into buckets, boards, and timelines."
            action={{ label: 'Create your first plan', icon: Plus, onClick: handleCreateFirstPlan }}
          />
        ) : (
          <EmptyState
            icon={LayoutGrid}
            title="No plan selected"
            description="Select a plan from the sidebar to view its board."
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex items-center flex-wrap gap-x-3 gap-y-2 px-6 py-3 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 flex-shrink-0">
        <ViewSwitcher />

        <div className="relative">
          <button
            ref={filterButtonRef}
            onClick={() => setFilterOpen(o => !o)}
            aria-expanded={filterOpen}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${activeFilters ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-300 text-blue-700 dark:text-blue-400' : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-gray-300 bg-white dark:bg-gray-800'}`}
          >
            <Filter size={13} />
            Filter
            {filterCount > 0 && <span className="bg-blue-600 text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px]">{filterCount}</span>}
          </button>
          {filterOpen && <FilterPanel onClose={closeFilters} />}
        </div>

        {/* Sort (desktop; on mobile it's in the board ⋯ menu) */}
        <div className="hidden sm:flex items-center gap-1.5">
          <ArrowDownWideNarrow size={13} className="text-gray-400" />
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value)}
            aria-label="Sort tasks"
            className="text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            <option value="manual">Manual order</option>
            {/* Non-manual sorts drive position from the sort key, so
                drag-to-reorder is disabled while one is active. */}
            <option value="priority">Priority</option>
            <option value="dueDate">Due date</option>
            <option value="title">Title</option>
          </select>
        </div>

        {/* Active filter chips */}
        {activeFilters && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {(state.filters.priorities || []).map(p => (
              <span key={p} className="flex items-center gap-1 px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 rounded-full text-xs">
                {state.priorities[p]?.name}
                <button aria-label={`Remove ${state.priorities[p]?.name ?? 'priority'} filter`} onClick={() => dispatch({ type: 'SET_FILTER', payload: { priorities: state.filters.priorities.filter(x => x !== p) } })}><X size={10} /></button>
              </span>
            ))}
            {state.filters.completionStatus !== 'all' && (
              <span className="flex items-center gap-1 px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 rounded-full text-xs capitalize">
                {state.filters.completionStatus}
                <button aria-label={`Remove ${state.filters.completionStatus} filter`} onClick={() => dispatch({ type: 'SET_FILTER', payload: { completionStatus: 'all' } })}><X size={10} /></button>
              </span>
            )}
            <button onClick={() => dispatch({ type: 'CLEAR_FILTERS' })} className="text-xs text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-colors">Clear all</button>
          </div>
        )}

        {/* Per-plan export / import (desktop buttons) */}
        <div className="ml-auto hidden sm:flex items-center gap-2">
          <button
            onClick={handleExportPlan}
            title="Export this plan to a file"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-gray-300 dark:hover:border-gray-600 bg-white dark:bg-gray-800 transition-all"
          >
            <Download size={13} /> Export plan
          </button>
          <button
            onClick={() => planFileRef.current?.click()}
            title="Import a plan file as a new plan"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-gray-300 dark:hover:border-gray-600 bg-white dark:bg-gray-800 transition-all"
          >
            <FilePlus size={13} /> Import plan
          </button>
        </div>

        {/* Mobile: board overflow (sort + per-plan export/import) */}
        <div className="ml-auto sm:hidden relative">
          <button ref={boardMenuButtonRef} onClick={() => setBoardMenuOpen(o => !o)} aria-label="Board options" aria-haspopup="menu" aria-expanded={boardMenuOpen}
            className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-800">
            <MoreHorizontal size={16} />
          </button>
          {boardMenuOpen && (
            <>
              <div aria-hidden="true" className="fixed inset-0 z-10" onClick={closeBoardMenu} />
              <div className="absolute right-0 top-10 z-20 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 py-1 min-w-48 animate-fade-in">
                <p className="px-3 pt-1.5 pb-1 text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Sort by</p>
                {[['manual', 'Manual order'], ['priority', 'Priority'], ['dueDate', 'Due date'], ['title', 'Title']].map(([v, l]) => (
                  <button key={v} onClick={() => { setSortBy(v); closeBoardMenu(); }}
                    className={`w-full flex items-center justify-between px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors ${sortBy === v ? 'text-blue-600 dark:text-blue-400 font-medium' : 'text-gray-700 dark:text-gray-300'}`}>
                    {l} {sortBy === v && <Check size={14} />}
                  </button>
                ))}
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <button onClick={() => { handleExportPlan(); closeBoardMenu(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                  <Download size={14} className="text-gray-400" /> Export plan
                </button>
                <button onClick={() => { planFileRef.current?.click(); closeBoardMenu(); }} className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                  <FilePlus size={14} className="text-gray-400" /> Import plan
                </button>
              </div>
            </>
          )}
        </div>

        <input ref={planFileRef} type="file" accept=".json" aria-label="Import plan from file" className="hidden" onChange={handleImportPlan} />
      </div>

      {/* Board */}
      {buckets.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={LayoutGrid}
            title="No buckets yet"
            description="Buckets are columns that hold your tasks. Add your first bucket to get started."
            action={{ label: 'Add bucket', icon: Plus, onClick: handleAddBucket }}
          />
        </div>
      ) : activeFilters && totalFiltered === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={FilterX}
            title="No tasks match your filters"
            description="Try adjusting or clearing your filters to see tasks."
            action={{ label: 'Clear filters', icon: X, onClick: () => dispatch({ type: 'CLEAR_FILTERS' }) }}
          />
        </div>
      ) : (
        <div className="flex-1 overflow-x-auto overflow-y-hidden scrollbar-thin">
          <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
            <div className="flex gap-4 p-6 h-full items-start min-w-max">
              <SortableContext items={buckets.map(b => b.id)} strategy={horizontalListSortingStrategy}>
                {buckets.map(bucket => (
                  <div key={bucket.id} className="group">
                    <BucketColumn
                      bucket={bucket}
                      tasks={getFilteredTasksForBucket(bucket.id)}
                      totalTaskCount={(allTasksByBucket[bucket.id] || []).length}
                      dragDisabled={sortBy !== 'manual'}
                      onTaskClick={onTaskClick}
                      toast={toast}
                      selectedIds={selectedIds}
                      onToggleSelect={toggleSelect}
                      selectionActive={selectionActive}
                    />
                  </div>
                ))}
              </SortableContext>

              {/* Add bucket */}
              <button onClick={handleAddBucket}
                className="flex-shrink-0 w-72 h-12 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:border-blue-400 hover:text-blue-500 transition-all text-sm font-medium">
                <Plus size={16} /> Add Bucket
              </button>
            </div>

            <DragOverlay>
              {activeTask && <TaskCardOverlay task={activeTask} />}
            </DragOverlay>
          </DndContext>
        </div>
      )}

      {/* Bulk action bar */}
      {selectionActive && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex flex-wrap sm:flex-nowrap justify-center items-center gap-2 w-max max-w-[calc(100vw-2rem)] px-3 py-2 rounded-2xl bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 shadow-2xl border border-gray-200 dark:border-gray-700 animate-fade-in">
          <span className="text-sm font-medium px-1">
            {selectedIds.size} selected
            {hiddenSelected.length > 0 && (
              <span
                className="ml-1 font-normal text-amber-700 dark:text-amber-500"
                title={`Hidden by the current filter: ${hiddenSelected.map(t => t.title).join(', ')}`}
              >
                {` · ${hiddenSelected.length} hidden`}
              </span>
            )}
          </span>
          <div className="w-px h-5 bg-gray-200 dark:bg-gray-700" />
          <button onClick={bulkComplete}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
            <CheckCircle2 size={14} /> Complete
          </button>
          <button onClick={() => bulkApply({ archived: true }, `${selectedIds.size} task(s) archived`)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
            <Archive size={14} /> Archive
          </button>
          <select
            value=""
            onChange={e => { if (e.target.value) bulkMove(e.target.value); }}
            aria-label="Move selected tasks to bucket"
            className="text-xs font-medium rounded-lg bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-white px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            <option value="">Move to…</option>
            {buckets.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button onClick={() => setBulkDeleteOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg text-red-600 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors">
            <Trash2 size={14} /> Delete
          </button>
          <div className="w-px h-5 bg-gray-200 dark:bg-gray-700" />
          <button onClick={clearSelection} aria-label="Clear selection" className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
            <X size={14} />
          </button>
        </div>
      )}

      <ConfirmDialog
        open={bulkDeleteOpen} onClose={() => setBulkDeleteOpen(false)} onConfirm={bulkDelete}
        title="Delete selected tasks?"
        message={bulkDeleteMessage}
      />
    </div>
  );
}
