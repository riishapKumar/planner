import { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Calendar } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { parseISO, format, differenceInDays, addDays, eachDayOfInterval, startOfDay, isSameDay } from 'date-fns';
import { AvatarStack } from '../ui/AvatarStack';
import { EmptyState } from '../ui/EmptyState';
import { ViewSwitcher } from '../ui/ViewSwitcher';
import { checklistProgress } from '../../utils/helpers';
import { safeColor } from '../../utils/colors';
import { resizeTaskDates } from '../../utils/ganttResize';
import { useEscapeClose } from '../../hooks/useEscapeClose';

const ZOOM_LEVELS = [
  { key: 'week', label: 'Week', pxPerDay: 48 },
  { key: 'month', label: 'Month', pxPerDay: 22 },
  { key: 'quarter', label: 'Quarter', pxPerDay: 9 },
];

function getTimelineRange(tasks, zoom) {
  // Normalize to midnight: task dates parse to local midnight, so a minDate
  // carrying the current time-of-day makes differenceInDays (full days only)
  // place every bar one column early.
  const today = startOfDay(new Date());
  let minDate = today, maxDate = addDays(today, 30);

  tasks.forEach(t => {
    const s = t.startDate ? parseISO(t.startDate) : null;
    const e = t.dueDate ? parseISO(t.dueDate) : null;
    for (const day of [s, e]) {
      if (day && day < minDate) minDate = day;
      if (day && day > maxDate) maxDate = day;
    }
  });

  // Pad
  const pad = zoom === 'week' ? 3 : zoom === 'month' ? 7 : 14;
  minDate = addDays(minDate, -pad);
  maxDate = addDays(maxDate, pad);

  return { minDate, maxDate };
}

function TimelineHeader({ days, pxPerDay }) {
  const months = [];
  let cur = null, curStart = 0;

  days.forEach((d, i) => {
    const m = format(d, 'MMM yyyy');
    if (m !== cur) {
      if (cur) months.push({ label: cur, start: curStart, end: i - 1 });
      cur = m; curStart = i;
    }
  });
  if (cur) months.push({ label: cur, start: curStart, end: days.length - 1 });

  return (
    <div className="relative flex-shrink-0" style={{ width: days.length * pxPerDay, height: 56 }}>
      {/* Month row */}
      <div className="flex border-b border-gray-200 dark:border-gray-700 h-[30px]">
        {months.map((m, i) => (
          <div key={i} className="border-r border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-600 dark:text-gray-400 px-2 py-1.5 bg-gray-50 dark:bg-gray-800/50 overflow-hidden whitespace-nowrap"
            style={{ width: (m.end - m.start + 1) * pxPerDay, minWidth: 0 }}>
            {m.label}
          </div>
        ))}
      </div>
      {/* Day row */}
      <div className="flex border-b border-gray-200 dark:border-gray-700 h-[26px]">
        {days.map((d, i) => (
          <div key={i} style={{ width: pxPerDay, minWidth: pxPerDay }}
            className={`border-r border-gray-100 dark:border-gray-700/50 text-center text-[10px] py-1 flex-shrink-0 ${isSameDay(d, new Date()) ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 font-bold' : 'text-gray-500 dark:text-gray-400'}`}>
            {pxPerDay >= 18 ? format(d, 'd') : (i % 5 === 0 ? format(d, 'd') : '')}
          </div>
        ))}
      </div>
    </div>
  );
}

function GanttBar({ task, minDate, pxPerDay, onTaskClick }) {
  const { state, dispatch } = usePlanner();
  const priority = state.priorities[task.priority];
  const pColor = safeColor(priority?.color);
  const today = new Date();
  const [tooltip, setTooltip] = useState(false);
  const [dragPreview, setDragPreview] = useState(null);
  const [resizeAnnouncement, setResizeAnnouncement] = useState('');
  const [tooltipPosition, setTooltipPosition] = useState({ left: 0, top: 32 });
  const rowRef = useRef(null);
  const barRef = useRef(null);
  const tooltipRef = useRef(null);
  const dragDx = dragPreview?.mode === 'move' ? dragPreview.dx : 0;
  const dragRef = useRef({ active: false, pointerId: null, startX: 0, moved: false, dx: 0 });
  const suppressClickRef = useRef(false);

  const shiftDates = (deltaDays) => {
    if (!deltaDays) return;
    const payload = { id: task.id };
    if (task.startDate) payload.startDate = format(addDays(parseISO(task.startDate), deltaDays), 'yyyy-MM-dd');
    if (task.dueDate) payload.dueDate = format(addDays(parseISO(task.dueDate), deltaDays), 'yyyy-MM-dd');
    dispatch({ type: 'UPDATE_TASK', payload });
  };

  const cancelDrag = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    suppressClickRef.current = true;
    setDragPreview(null);
  };
  // A pointer gesture can retain capture while focus is on the timeline in
  // WebKit. Register with the shared Escape stack instead of relying on focus.
  useEscapeClose(!!dragPreview, cancelDrag);

  // A date/zoom change outside this gesture invalidates its captured snapshot.
  useEffect(() => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    suppressClickRef.current = true;
    setDragPreview(null);
  }, [task.startDate, task.dueDate, pxPerDay]);

  useLayoutEffect(() => {
    if (!tooltip && !dragPreview) return;
    const scrollViewport = rowRef.current?.closest('[aria-label="Gantt timeline"]');
    const position = () => {
      const row = rowRef.current?.getBoundingClientRect();
      const bar = barRef.current?.getBoundingClientRect();
      const popup = tooltipRef.current?.getBoundingClientRect();
      const viewport = scrollViewport?.getBoundingClientRect();
      if (!row || !bar || !popup || !viewport || !popup.width) return;
      // Dates and duration must remain readable when an edge is near either
      // side of the scroll viewport. Reposition above the row if needed too.
      const left = Math.max(viewport.left + 8, Math.min(bar.left + bar.width / 2, viewport.right - popup.width - 8));
      const top = row.bottom + popup.height + 4 <= viewport.bottom ? row.bottom + 4 : Math.max(viewport.top + 8, row.top - popup.height - 4);
      setTooltipPosition({ left: left - row.left, top: top - row.top });
    };
    position();
    window.addEventListener('resize', position);
    scrollViewport?.addEventListener('scroll', position);
    return () => {
      window.removeEventListener('resize', position);
      scrollViewport?.removeEventListener('scroll', position);
    };
  }, [tooltip, dragPreview, task.startDate, task.dueDate, pxPerDay]);

  // The body remains mouse-drag/touch-scroll. Explicit sibling edge buttons
  // opt into touch resizing; there are no interactive controls inside a button.
  const dragHandlers = (mode = 'move') => ({
    onPointerDown: (e) => {
      if (dragRef.current.active) return;
      suppressClickRef.current = false;
      setResizeAnnouncement('');
      if ((mode === 'move' && e.pointerType !== 'mouse') || e.button !== 0 || e.isPrimary === false) return;
      e.stopPropagation();
      // Keep the control discoverable after a gesture without scrolling the
      // timeline on press. Cancellation itself does not depend on focus.
      e.currentTarget.focus({ preventScroll: true });
      dragRef.current = { active: true, pointerId: e.pointerId, startX: e.clientX, moved: false, dx: 0, mode, scale: pxPerDay, task };
      setDragPreview({ mode, dx: 0, days: 0 });
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    },
    onPointerMove: (e) => {
      if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
      const dx = e.clientX - dragRef.current.startX;
      dragRef.current.dx = dx;
      if (Math.abs(dx) > 3) dragRef.current.moved = true;
      setDragPreview({ mode: dragRef.current.mode, dx, days: Math.round(dx / dragRef.current.scale) });
    },
    onPointerUp: (e) => {
      if (!dragRef.current.active || dragRef.current.pointerId !== e.pointerId) return;
      const { dx, moved, mode: operation, scale, task: original } = dragRef.current;
      dragRef.current.active = false;
      setDragPreview(null);
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
      if (moved) {
        suppressClickRef.current = true;
        const days = Math.round(dx / scale);
        if (operation === 'move') shiftDates(days);
        else {
          const dates = resizeTaskDates(original, operation, days);
          if (dates) dispatch({ type: 'UPDATE_TASK', payload: { id: original.id, ...dates } });
        }
      }
    },
    // Abort cleanly if the browser cancels the pointer (touch gesture, focus
    // loss) — otherwise the bar keeps following the cursor button-free and the
    // next click commits an unintended reschedule.
    onPointerCancel: cancelDrag,
    onLostPointerCapture: cancelDrag,
    onKeyDown: (e) => {
      if (mode !== 'move' && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault(); e.stopPropagation();
        const days = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 7 : 1);
        const dates = resizeTaskDates(task, mode, days);
        if (dates) {
          dispatch({ type: 'UPDATE_TASK', payload: { id: task.id, ...dates } });
          setResizeAnnouncement(`${task.title}: start ${dates.startDate}, due ${dates.dueDate}, ${differenceInDays(parseISO(dates.dueDate), parseISO(dates.startDate)) + 1} days`);
        }
      }
    },
    onClick: (e) => {
      if (mode !== 'move') { e.preventDefault(); e.stopPropagation(); return; }
      // A released drag can synthesize click. Keyboard clicks have detail=0
      // and must keep working even after a cancelled pointer gesture.
      if (suppressClickRef.current && e.detail !== 0) {
        suppressClickRef.current = false;
        e.preventDefault();
        return;
      }
      suppressClickRef.current = false;
      onTaskClick(task, e.currentTarget);
    },
  });

  const taskName = `Open timeline task: ${task.title}${task.completed ? ', completed' : ''}`;

  if (!task.startDate && !task.dueDate) return null;

  if (!task.startDate && task.dueDate) {
    // Diamond marker
    const dueD = parseISO(task.dueDate);
    const left = differenceInDays(dueD, minDate) * pxPerDay;
    return (
      <div className="relative h-8 w-full flex items-center">
        <button {...dragHandlers()}
          aria-label={`${taskName}, due ${task.dueDate}`}
          className="absolute w-8 h-8 flex items-center justify-center hover:scale-110 cursor-pointer md:cursor-grab md:active:cursor-grabbing touch-auto select-none"
          style={{ left: left + (pxPerDay - 32) / 2, transform: `translateX(${dragDx}px)` }}
          title={task.title}>
          <span aria-hidden="true" className="w-4 h-4 border-2 border-gray-600 dark:border-gray-300 rotate-45" style={{ backgroundColor: pColor + '40' }} />
        </button>
      </div>
    );
  }

  const resized = dragPreview && dragPreview.mode !== 'move' ? resizeTaskDates(task, dragPreview.mode, dragPreview.days) : null;
  const startD = parseISO(resized?.startDate || task.startDate);
  const endD = parseISO(resized?.dueDate || task.dueDate || task.startDate);
  const left = Math.max(0, differenceInDays(startD, minDate)) * pxPerDay;
  const duration = Math.max(1, differenceInDays(endD, startD) + 1);
  const width = duration * pxPerDay;
  const overdue = !task.completed && task.dueDate && task.dueDate < format(today, 'yyyy-MM-dd');

  const barColor = task.completed ? '#9ca3af' : overdue ? '#ef4444' : pColor;
  const { done: checkDone, total: checkTotal } = checklistProgress(task);
  const pct = checkTotal ? Math.round((checkDone / checkTotal) * 100) : (task.completed ? 100 : 0);

  return (
    <div ref={rowRef} className="group/gantt relative h-8 w-full flex items-center">
      <button
        ref={barRef}
        {...dragHandlers()}
        onMouseEnter={() => setTooltip('move')}
        onMouseLeave={() => setTooltip(false)}
        onFocus={() => setTooltip('move')}
        onBlur={() => setTooltip(false)}
        aria-label={taskName}
        className="absolute h-6 rounded-full flex items-center px-4 gap-1.5 hover:opacity-90 overflow-hidden cursor-pointer md:cursor-grab md:active:cursor-grabbing touch-auto select-none"
        style={{ left, width, backgroundColor: barColor + '25', border: `1.5px solid ${barColor}`, transform: `translateX(${dragDx ?? 0}px)` }}
        title="Drag to move this task. Drag its edges to change duration."
      >
        {/* Bound the progress tint: 40% made arbitrary black/white priorities
            lower title contrast below AA even with a neutral foreground. */}
        <div data-gantt-progress className="h-full absolute left-0 top-0 rounded-full opacity-20" style={{ width: `${pct}%`, backgroundColor: barColor }} />
        {/* Neutral text: the bar's own accent over its 25% tint fails AA. */}
        <span className={`relative z-10 text-[10px] font-semibold truncate text-gray-800 dark:text-gray-100 ${task.completed ? 'line-through' : ''}`}>{task.title}</span>
      </button>

      {['start', 'end'].map(edge => (
        <button key={edge} type="button" {...dragHandlers(edge)}
          aria-label={`Resize ${edge === 'start' ? 'start' : 'due'} date: ${task.title}`}
          title={`Drag to change the ${edge === 'start' ? 'start' : 'due'} date. Arrow keys adjust one day; Shift adjusts one week.`}
          onMouseEnter={() => setTooltip(edge)} onMouseLeave={() => setTooltip(false)}
          onFocus={() => setTooltip(edge)} onBlur={() => setTooltip(false)}
          className="group absolute top-0 z-10 h-8 w-6 flex items-center justify-center rounded-full cursor-ew-resize touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          style={{ left: edge === 'start' ? left - (width < 32 ? 24 : 6) : left + width - (width < 32 ? 0 : 18), transform: `translateX(${dragDx}px)` }}>
          <span aria-hidden="true"
            className={`w-3 h-6 border-y-2 opacity-0 transition-opacity duration-150 group-hover/gantt:opacity-50 group-focus-visible:opacity-100 ${edge === 'start' ? 'rounded-l-full border-l-2' : 'rounded-r-full border-r-2'}`}
            style={{ borderColor: barColor, backgroundColor: barColor + '18', opacity: tooltip === edge || dragPreview?.mode === edge ? 1 : undefined }} />
        </button>
      ))}
      <span role="status" className="sr-only">
        {dragPreview ? `${task.title}: ${format(startD, 'MMM d, yyyy')} to ${format(endD, 'MMM d, yyyy')}, ${duration} ${duration === 1 ? 'day' : 'days'}` : resizeAnnouncement}
      </span>

      {(tooltip || dragPreview) && (
        <div ref={tooltipRef} role="tooltip" className="absolute z-50 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl p-3 text-xs w-52 pointer-events-none"
          style={tooltipPosition}>
          <p className="font-semibold mb-1">{task.title}</p>
          <p className="text-gray-500 dark:text-gray-400">Start: {format(startD, 'MMM d, yyyy')}</p>
          <p className={overdue ? 'text-red-700 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}>Due: {format(endD, 'MMM d, yyyy')}</p>
          <p className="font-medium text-gray-700 dark:text-gray-200">Duration: {duration} {duration === 1 ? 'day' : 'days'}</p>
          {priority && (
            <p className="mt-1 font-medium text-gray-800 dark:text-gray-100 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: safeColor(pColor) }} />
              {priority.name}
            </p>
          )}
          {checkTotal > 0 && <p className="text-gray-500 dark:text-gray-400 mt-1">{pct}% complete ({checkDone}/{checkTotal})</p>}
        </div>
      )}
    </div>
  );
}

export function GanttView({ onTaskClick, taskDetailOpen = false }) {
  const { state, dispatch, getBucketsForPlan, getTasksForBucket, applyFilters } = usePlanner();
  const { currentPlanId } = state;
  const [zoom, setZoom] = useState('month');
  const [collapsed, setCollapsed] = useState({});
  const [taskColumnCollapsed, setTaskColumnCollapsed] = useState(false);
  const scrollRef = useRef(null);
  const viewRef = useRef(null);
  const zoomControlRef = useRef(null);
  const taskTriggerRef = useRef(null);

  const openTask = (task, trigger) => {
    taskTriggerRef.current = trigger;
    onTaskClick(task);
  };
  useEffect(() => {
    if (taskDetailOpen || !taskTriggerRef.current) return;
    const trigger = taskTriggerRef.current;
    taskTriggerRef.current = null;
    if (viewRef.current?.closest('[inert]')) return;
    const target = trigger?.isConnected ? trigger
      : scrollRef.current?.querySelector('button[aria-label^="Open task:"]')
        || scrollRef.current || zoomControlRef.current;
    target?.focus();
  }, [taskDetailOpen]);

  const zoomConfig = ZOOM_LEVELS.find(z => z.key === zoom);
  const pxPerDay = zoomConfig.pxPerDay;

  const buckets = useMemo(() => getBucketsForPlan(currentPlanId), [getBucketsForPlan, currentPlanId]);
  // Respect the global search/filters like the board does. Computed once per
  // relevant change instead of three times per bucket per render.
  const unfilteredByBucket = useMemo(
    () => Object.fromEntries(buckets.map(b => [b.id, getTasksForBucket(b.id)])),
    [buckets, getTasksForBucket]);
  const tasksByBucket = useMemo(
    () => Object.fromEntries(buckets.map(b => [b.id, applyFilters(unfilteredByBucket[b.id])])),
    [buckets, unfilteredByBucket, applyFilters]);
  const tasksFor = (bucketId) => tasksByBucket[bucketId] || [];
  const allTasks = useMemo(() => Object.values(tasksByBucket).flat(), [tasksByBucket]);
  const hasDated = allTasks.some(t => t.startDate || t.dueDate);
  const hasUnfilteredDated = Object.values(unfilteredByBucket).some(tasks => tasks.some(t => t.startDate || t.dueDate));

  const { minDate, days } = useMemo(() => {
    const range = getTimelineRange(allTasks, zoom);
    return { ...range, days: eachDayOfInterval({ start: range.minDate, end: range.maxDate }) };
  }, [allTasks, zoom]);
  const totalWidth = days.length * pxPerDay;
  const todayLeft = differenceInDays(new Date(), minDate) * pxPerDay;

  const toggleCollapse = (id) => setCollapsed(c => ({ ...c, [id]: !(Object.hasOwn(c, id) && c[id]) }));

  // Scroll to today on mount and whenever the zoom changes.
  // `todayLeft` is deliberately NOT a dependency: it moves whenever filtering
  // shifts the timeline's start, and recentering then would yank the scroll
  // position out from under someone mid-scroll. Jumping to today is a response
  // to changing the view, not to the data changing underneath it.
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = Math.max(0, todayLeft - 200);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  const ROW_H = 44;

  if (!currentPlanId) return null;

  return (
    <div ref={viewRef} className="flex flex-col h-full min-w-0">
      {/* Toolbar */}
      <div className="flex items-center flex-wrap gap-x-3 gap-y-2 px-3 md:px-6 py-3 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 flex-shrink-0">
        <ViewSwitcher />
        <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
          {ZOOM_LEVELS.map(z => (
            <button key={z.key} ref={zoom === z.key ? zoomControlRef : null} onClick={() => setZoom(z.key)} aria-pressed={zoom === z.key}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${zoom === z.key ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm' : 'text-gray-600 dark:text-gray-300'}`}>
              {z.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setTaskColumnCollapsed(c => !c)}
          aria-label={taskColumnCollapsed ? 'Expand task column' : 'Collapse task column'}
          aria-pressed={taskColumnCollapsed}
          className="md:hidden flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700"
        >
          {taskColumnCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          Task names
        </button>
        <span className="hidden md:inline text-xs text-gray-500 dark:text-gray-400">Today: <span className="font-medium text-gray-600 dark:text-gray-300">{format(new Date(), 'MMM d, yyyy')}</span></span>
      </div>

      {!hasDated ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={Calendar}
            title={hasUnfilteredDated ? 'No matching scheduled tasks' : 'No scheduled tasks'}
            description={hasUnfilteredDated
              ? 'Scheduled tasks are hidden by your search or filters. Clear them to see the timeline.'
              : 'The timeline shows tasks with a start or due date. Add dates to your tasks to see them here.'}
            action={hasUnfilteredDated ? { label: 'Clear filters', onClick: () => dispatch({ type: 'CLEAR_FILTERS' }) } : undefined}
          />
        </div>
      ) : (
      // One scroll viewport and one DOM row per task keep the name and bar
      // aligned for wheel, touch and keyboard scrolling.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The scroll viewport needs a tab stop for native keyboard scrolling.
      <div ref={scrollRef} role="region" aria-label="Gantt timeline" tabIndex={0}
        className={`flex-1 min-h-0 min-w-0 overflow-auto scrollbar-thin ${taskColumnCollapsed ? '[--task-column-width:44px]' : '[--task-column-width:128px]'} md:[--task-column-width:240px]`}>
        <div style={{ width: `calc(var(--task-column-width) + ${totalWidth}px)` }}>
          <div className="sticky top-0 z-30 grid bg-white dark:bg-gray-900" style={{ gridTemplateColumns: `var(--task-column-width) ${totalWidth}px` }}>
            <div style={{ height: 56 }} className="sticky left-0 z-40 border-b border-r border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 flex items-end px-3 pb-1">
              <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Task</span>
            </div>
            <TimelineHeader days={days} pxPerDay={pxPerDay} />
          </div>

          {buckets.map(bucket => {
            const tasks = tasksFor(bucket.id);
            const isCollapsed = Object.hasOwn(collapsed, bucket.id) && !!collapsed[bucket.id];
            const gridStyle = { gridTemplateColumns: `var(--task-column-width) ${totalWidth}px` };
            const compactText = taskColumnCollapsed ? 'sr-only md:not-sr-only' : '';
            return (
              <div key={bucket.id}>
                <div className="grid" style={gridStyle}>
                  <button onClick={() => toggleCollapse(bucket.id)}
                    aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} bucket: ${bucket.name}`}
                    aria-expanded={!isCollapsed} title={bucket.name}
                    className="sticky left-0 z-20 w-full min-w-0 flex items-center gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border-b border-r border-gray-200 dark:border-gray-700 transition-colors text-left"
                    style={{ height: ROW_H }}>
                    {isCollapsed ? <ChevronRight size={13} className="flex-shrink-0 text-gray-500 dark:text-gray-400" /> : <ChevronDown size={13} className="flex-shrink-0 text-gray-500 dark:text-gray-400" />}
                    <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${taskColumnCollapsed ? 'hidden md:block' : ''}`} style={{ backgroundColor: safeColor(bucket.color) }} />
                    <span className={`text-xs font-semibold text-gray-700 dark:text-gray-300 truncate ${compactText}`}>{bucket.name}</span>
                    <span className={`ml-auto text-[10px] text-gray-500 dark:text-gray-400 ${compactText}`}>{tasks.length}</span>
                  </button>
                  <div style={{ height: ROW_H }} className="relative border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/20">
                    <div aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-blue-500 opacity-60 pointer-events-none" style={{ left: todayLeft }} />
                  </div>
                </div>
                {!isCollapsed && tasks.map(task => {
                  const assignees = (task.assigneeIds || []).map(id => state.members[id]).filter(Boolean);
                  const priority = state.priorities[task.priority];
                  return (
                    <div key={task.id} className="grid" style={gridStyle} data-gantt-task={task.id}>
                      <button onClick={event => openTask(task, event.currentTarget)}
                        aria-label={`Open task: ${task.title}${task.completed ? ', completed' : ''}`} title={task.title}
                        className="sticky left-0 z-20 min-w-0 w-full flex items-center gap-2 px-3 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 border-b border-r border-gray-100 dark:border-gray-800 transition-colors text-left"
                        style={{ height: ROW_H }}>
                        <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: safeColor(priority?.color) }} />
                        <span className={`text-xs truncate flex-1 ${task.completed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-300'} ${compactText}`}>{task.title}</span>
                        <span className={`hidden ${taskColumnCollapsed ? 'md:block' : 'sm:block'}`}><AvatarStack members={assignees} size="xs" max={2} /></span>
                      </button>
                      <div style={{ height: ROW_H }} className="relative min-w-0 flex items-center border-b border-gray-50 dark:border-gray-800 hover:bg-blue-50/20 dark:hover:bg-blue-900/5 transition-colors">
                        {/* One gradient per row avoids rows × days DOM nodes. */}
                        <div aria-hidden="true" className="absolute inset-0 pointer-events-none"
                          style={{ backgroundImage: `repeating-linear-gradient(to right, transparent 0, transparent ${pxPerDay - 1}px, rgba(128,128,128,0.12) ${pxPerDay - 1}px, rgba(128,128,128,0.12) ${pxPerDay}px)` }} />
                        <div aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-blue-500 opacity-60 pointer-events-none" style={{ left: todayLeft }} />
                        <GanttBar task={task} minDate={minDate} pxPerDay={pxPerDay} onTaskClick={openTask} />
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      )}
    </div>
  );
}
