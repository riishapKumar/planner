import { useState, useMemo, useRef, useEffect } from 'react';
import { ChevronDown, ChevronRight, Calendar } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { parseISO, format, differenceInDays, addDays, eachDayOfInterval, startOfDay, isSameDay } from 'date-fns';
import { AvatarStack } from '../ui/AvatarStack';
import { EmptyState } from '../ui/EmptyState';
import { ViewSwitcher } from '../ui/ViewSwitcher';
import { checklistProgress } from '../../utils/helpers';
import { safeColor } from '../../utils/colors';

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
    if (s && s < minDate) minDate = s;
    if (e && e > maxDate) maxDate = e;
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
    <div className="relative flex-shrink-0" style={{ width: days.length * pxPerDay }}>
      {/* Month row */}
      <div className="flex border-b border-gray-200 dark:border-gray-700">
        {months.map((m, i) => (
          <div key={i} className="border-r border-gray-200 dark:border-gray-700 text-xs font-semibold text-gray-600 dark:text-gray-400 px-2 py-1.5 bg-gray-50 dark:bg-gray-800/50 overflow-hidden whitespace-nowrap"
            style={{ width: (m.end - m.start + 1) * pxPerDay, minWidth: 0 }}>
            {m.label}
          </div>
        ))}
      </div>
      {/* Day row */}
      <div className="flex border-b border-gray-200 dark:border-gray-700">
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
  const pColor = priority?.color || '#9ca3af';
  const today = new Date();
  const [tooltip, setTooltip] = useState(false);
  const [dragDx, setDragDx] = useState(0);          // visual offset only
  const dragRef = useRef({ active: false, startX: 0, moved: false, dx: 0 });

  const shiftDates = (deltaDays) => {
    if (!deltaDays) return;
    const payload = { id: task.id };
    if (task.startDate) payload.startDate = format(addDays(parseISO(task.startDate), deltaDays), 'yyyy-MM-dd');
    if (task.dueDate) payload.dueDate = format(addDays(parseISO(task.dueDate), deltaDays), 'yyyy-MM-dd');
    dispatch({ type: 'UPDATE_TASK', payload });
  };

  // Drag the bar horizontally to reschedule. A non-moving press is treated as a
  // click (opens the task); a drag snaps to whole days on release. Gating lives
  // on the ref so it's synchronous (no stale-state between pointer events).
  const dragHandlers = {
    onPointerDown: (e) => {
      e.stopPropagation();
      dragRef.current = { active: true, startX: e.clientX, moved: false, dx: 0 };
      setDragDx(0);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    },
    onPointerMove: (e) => {
      if (!dragRef.current.active) return;
      const dx = e.clientX - dragRef.current.startX;
      dragRef.current.dx = dx;
      if (Math.abs(dx) > 3) dragRef.current.moved = true;
      setDragDx(dx);
    },
    onPointerUp: () => {
      if (!dragRef.current.active) return;
      const { dx, moved } = dragRef.current;
      dragRef.current.active = false;
      setDragDx(0);
      if (!moved) { onTaskClick(task); return; }
      shiftDates(Math.round(dx / pxPerDay));
    },
    // Abort cleanly if the browser cancels the pointer (touch gesture, focus
    // loss) — otherwise the bar keeps following the cursor button-free and the
    // next click commits an unintended reschedule.
    onPointerCancel: () => {
      dragRef.current.active = false;
      setDragDx(0);
    },
  };

  if (!task.startDate && !task.dueDate) return null;

  if (!task.startDate && task.dueDate) {
    // Diamond marker
    const dueD = parseISO(task.dueDate);
    const left = differenceInDays(dueD, minDate) * pxPerDay;
    return (
      <div className="relative h-8 flex items-center" style={{ paddingLeft: left }}>
        <button {...dragHandlers}
          className="w-4 h-4 border-2 border-current hover:scale-110 cursor-grab active:cursor-grabbing touch-none"
          style={{ color: pColor, backgroundColor: pColor + '40', transform: `translateX(${dragDx ?? 0}px) rotate(45deg)` }}
          title={task.title} />
      </div>
    );
  }

  const startD = task.startDate ? parseISO(task.startDate) : parseISO(task.dueDate);
  const endD = task.dueDate ? parseISO(task.dueDate) : parseISO(task.startDate);
  const left = Math.max(0, differenceInDays(startD, minDate)) * pxPerDay;
  const width = Math.max(pxPerDay, (differenceInDays(endD, startD) + 1) * pxPerDay);
  const overdue = !task.completed && task.dueDate && task.dueDate < format(today, 'yyyy-MM-dd');

  const barColor = task.completed ? '#9ca3af' : overdue ? '#ef4444' : pColor;
  const { done: checkDone, total: checkTotal } = checklistProgress(task);
  const pct = checkTotal ? Math.round((checkDone / checkTotal) * 100) : (task.completed ? 100 : 0);

  return (
    <div className="relative h-8 flex items-center">
      <button
        {...dragHandlers}
        onMouseEnter={() => setTooltip(true)}
        onMouseLeave={() => setTooltip(false)}
        className={`absolute h-6 rounded-full flex items-center px-2 gap-1.5 hover:opacity-90 overflow-hidden cursor-grab active:cursor-grabbing touch-none`}
        style={{ left, width, backgroundColor: barColor + '25', border: `1.5px solid ${barColor}`, transform: `translateX(${dragDx ?? 0}px)` }}
        title="Drag to reschedule"
      >
        <div className="h-full absolute left-0 top-0 rounded-full opacity-40" style={{ width: `${pct}%`, backgroundColor: barColor }} />
        {/* Neutral text: the bar's own accent over its 25% tint fails AA. */}
        <span className={`relative z-10 text-[10px] font-semibold truncate text-gray-800 dark:text-gray-100 ${task.completed ? 'line-through' : ''}`}>{task.title}</span>
      </button>

      {tooltip && (
        <div className="absolute z-50 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl p-3 text-xs w-52 pointer-events-none"
          style={{ left: left + width / 2, top: 32 }}>
          <p className="font-semibold mb-1">{task.title}</p>
          {task.startDate && <p className="text-gray-500 dark:text-gray-400">Start: {format(parseISO(task.startDate), 'MMM d, yyyy')}</p>}
          {task.dueDate && <p className={overdue ? 'text-red-700 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}>Due: {format(parseISO(task.dueDate), 'MMM d, yyyy')}</p>}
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

export function GanttView({ onTaskClick }) {
  const { state, getBucketsForPlan, getTasksForBucket, applyFilters } = usePlanner();
  const { currentPlanId } = state;
  const [zoom, setZoom] = useState('month');
  const [collapsed, setCollapsed] = useState({});
  const scrollRef = useRef(null);

  const zoomConfig = ZOOM_LEVELS.find(z => z.key === zoom);
  const pxPerDay = zoomConfig.pxPerDay;

  const buckets = useMemo(() => getBucketsForPlan(currentPlanId), [getBucketsForPlan, currentPlanId]);
  // Respect the global search/filters like the board does. Computed once per
  // relevant change instead of three times per bucket per render.
  const tasksByBucket = useMemo(
    () => Object.fromEntries(buckets.map(b => [b.id, applyFilters(getTasksForBucket(b.id))])),
    [buckets, getTasksForBucket, applyFilters]);
  const tasksFor = (bucketId) => tasksByBucket[bucketId] || [];
  const allTasks = useMemo(() => Object.values(tasksByBucket).flat(), [tasksByBucket]);
  const hasDated = allTasks.some(t => t.startDate || t.dueDate);

  const { minDate, days } = useMemo(() => {
    const range = getTimelineRange(allTasks, zoom);
    return { ...range, days: eachDayOfInterval({ start: range.minDate, end: range.maxDate }) };
  }, [allTasks, zoom]);
  const totalWidth = days.length * pxPerDay;
  const todayLeft = differenceInDays(new Date(), minDate) * pxPerDay;

  const toggleCollapse = (id) => setCollapsed(c => ({ ...c, [id]: !c[id] }));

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

  const LEFT_COL = 240;
  const ROW_H = 44;

  if (!currentPlanId) return null;

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex items-center flex-wrap gap-x-3 gap-y-2 px-6 py-3 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 flex-shrink-0">
        <ViewSwitcher />
        <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
          {ZOOM_LEVELS.map(z => (
            <button key={z.key} onClick={() => setZoom(z.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${zoom === z.key ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm' : 'text-gray-600 dark:text-gray-300'}`}>
              {z.label}
            </button>
          ))}
        </div>
        <span className="hidden md:inline text-xs text-gray-500 dark:text-gray-400">Today: <span className="font-medium text-gray-600 dark:text-gray-300">{format(new Date(), 'MMM d, yyyy')}</span></span>
      </div>

      {!hasDated ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={Calendar}
            title="No scheduled tasks"
            description="The timeline shows tasks with a start or due date. Add dates to your tasks to see them here."
          />
        </div>
      ) : (
      <div className="flex flex-1 overflow-hidden">
        {/* Left panel - task list */}
        <div className="flex-shrink-0 overflow-y-auto scrollbar-thin bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-700" style={{ width: LEFT_COL }}>
          {/* Header placeholder */}
          <div style={{ height: 56 }} className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 flex items-end px-3 pb-1">
            <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Task</span>
          </div>

          {buckets.map(bucket => {
            const tasks = tasksFor(bucket.id);
            const isCollapsed = collapsed[bucket.id];
            return (
              <div key={bucket.id}>
                <button onClick={() => toggleCollapse(bucket.id)}
                  className="w-full flex items-center gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800/60 hover:bg-gray-100 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-700/50 transition-colors"
                  style={{ height: ROW_H }}>
                  {isCollapsed ? <ChevronRight size={13} className="text-gray-400" /> : <ChevronDown size={13} className="text-gray-400" />}
                  <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: bucket.color }} />
                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 truncate">{bucket.name}</span>
                  <span className="ml-auto text-[10px] text-gray-500 dark:text-gray-400">{tasks.length}</span>
                </button>
                {!isCollapsed && tasks.map(task => {
                  const assignees = (task.assigneeIds || []).map(id => state.members[id]).filter(Boolean);
                  const priority = state.priorities[task.priority];
                  return (
                    <button key={task.id} onClick={() => onTaskClick(task)}
                      className="w-full flex items-center gap-2 px-3 hover:bg-gray-50 dark:hover:bg-gray-800 border-b border-gray-50 dark:border-gray-800 transition-colors text-left"
                      style={{ height: ROW_H }}>
                      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: priority?.color || '#9ca3af' }} />
                      <span className={`text-xs truncate flex-1 ${task.completed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-300'}`}>{task.title}</span>
                      <AvatarStack members={assignees} size="xs" max={2} />
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Right panel - timeline */}
        <div ref={scrollRef} className="flex-1 overflow-x-auto overflow-y-auto scrollbar-thin">
          <div style={{ width: totalWidth, minWidth: totalWidth }} className="relative">
            {/* Header */}
            <div className="sticky top-0 z-20 bg-white dark:bg-gray-900">
              <TimelineHeader days={days} pxPerDay={pxPerDay} />
            </div>

            {/* Today line */}
            <div className="absolute top-0 bottom-0 z-10 pointer-events-none" style={{ left: todayLeft }}>
              <div className="w-0.5 h-full bg-blue-500 opacity-60" />
              <div className="absolute top-14 -translate-x-1/2 w-2 h-2 rounded-full bg-blue-500" />
            </div>

            {/* Rows */}
            {buckets.map(bucket => {
              const tasks = tasksFor(bucket.id);
              const isCollapsed = collapsed[bucket.id];
              return (
                <div key={bucket.id}>
                  <div style={{ height: ROW_H }} className="border-b border-gray-100 dark:border-gray-700/50 bg-gray-50/50 dark:bg-gray-800/20" />
                  {!isCollapsed && tasks.map(task => (
                    <div key={task.id} style={{ height: ROW_H }}
                      className="relative border-b border-gray-50 dark:border-gray-800 hover:bg-blue-50/20 dark:hover:bg-blue-900/5 transition-colors">
                      {/* Grid lines as a repeating CSS gradient — one div per
                          day per row was rows × days DOM nodes (thousands at
                          quarter zoom). The today column is marked by the
                          shared today-line overlay. */}
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          backgroundImage: `repeating-linear-gradient(to right, transparent 0, transparent ${pxPerDay - 1}px, rgba(128,128,128,0.12) ${pxPerDay - 1}px, rgba(128,128,128,0.12) ${pxPerDay}px)`,
                        }}
                      />
                      <div className="absolute inset-0 flex items-center">
                        <GanttBar task={task} minDate={minDate} pxPerDay={pxPerDay} onTaskClick={onTaskClick} />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
