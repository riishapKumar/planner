import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Calendar } from 'lucide-react';
import { format, isSameMonth, isToday, parseISO } from 'date-fns';
import { usePlanner } from '../../context/PlannerContext';
import { getCalendarDays } from '../../utils/dates';
import { safeColor } from '../../utils/colors';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { PriorityBadge } from '../ui/PriorityBadge';
import { ViewSwitcher } from '../ui/ViewSwitcher';
import { DatePicker } from '../ui/DatePicker';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MOBILE_QUERY = '(max-width: 767px)';

function useMobileAgenda() {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return mobile;
}

const taskName = (task, priority) =>
  `Open task: ${task.title}${task.completed ? ', completed' : ''}${priority ? `, ${priority.name} priority` : ''}`;

function ScheduleTaskList({ tasks, priorities, onTaskClick }) {
  return (
    <ul className="space-y-2">
      {tasks.map(task => (
        <li key={task.id}>
          <button onClick={event => onTaskClick(task, event.currentTarget)} aria-label={taskName(task, priorities[task.priority])}
            className="w-full text-left p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
            <span className={`block text-sm font-medium text-gray-800 dark:text-gray-100 break-words [overflow-wrap:anywhere] ${task.completed ? 'line-through' : ''}`}>{task.title}</span>
            <span className="flex items-center gap-2 flex-wrap mt-1.5">
              <PriorityBadge priority={priorities[task.priority]} />
              <span className="text-xs text-gray-500 dark:text-gray-400">{task.completed ? 'Completed' : 'Incomplete'}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function restoreScheduleFocus(root, trigger, todayButton) {
  if (!root || root.closest('[inert]')) return;
  // Editing can archive a task, move its due date or make it stop matching the
  // current filters. Keep focus in the surviving modal/list when its opener
  // disappears; an empty month still has the Today navigation control.
  const target = trigger?.isConnected ? trigger
    : root.querySelector('[role="dialog"] button:not([disabled])')
      || root.querySelector('[role="region"] button[aria-label^="Open task:"]')
      || todayButton;
  target?.focus();
}

export function ScheduleView({ onTaskClick, taskDetailOpen = false }) {
  const { state, getTasksForPlan, getPriorities, applyFilters } = usePlanner();
  const { currentPlanId } = state;
  const [date, setDate] = useState(new Date());
  const [overflowDate, setOverflowDate] = useState(null);
  const mobile = useMobileAgenda();
  const scheduleRef = useRef(null);
  const todayRef = useRef(null);
  const taskTriggerRef = useRef(null);
  const overflowTriggerRef = useRef(null);

  const openTask = (task, trigger) => {
    // Capture before making the Schedule inert: browsers can move focus to the
    // body immediately, before the drawer's passive focus effect runs.
    taskTriggerRef.current = trigger;
    onTaskClick(task);
  };
  useEffect(() => {
    if (taskDetailOpen || !taskTriggerRef.current) return;
    const trigger = taskTriggerRef.current;
    taskTriggerRef.current = null;
    restoreScheduleFocus(scheduleRef.current, trigger, todayRef.current);
  }, [taskDetailOpen]);
  useEffect(() => {
    if (overflowDate || taskDetailOpen || !overflowTriggerRef.current) return;
    const trigger = overflowTriggerRef.current;
    overflowTriggerRef.current = null;
    restoreScheduleFocus(scheduleRef.current, trigger, todayRef.current);
  }, [overflowDate, taskDetailOpen]);

  const year = date.getFullYear();
  const month = date.getMonth();
  const calDays = getCalendarDays(year, month);
  const monthKey = format(date, 'yyyy-MM');
  const planTasks = getTasksForPlan(currentPlanId);
  // Use the same filter path as Board. Dates stay local yyyy-MM-dd strings:
  // grouping never converts them to UTC, including around DST and leap days.
  const tasks = applyFilters(planTasks);
  const byDay = {};
  for (const task of tasks) {
    if (!task.dueDate) continue;
    (byDay[task.dueDate] ||= []).push(task);
  }
  const monthDays = Object.keys(byDay).filter(key => key.startsWith(monthKey + '-')).sort();
  const hasMonthTasks = monthDays.length > 0;
  const monthHasUnfilteredTasks = planTasks.some(t => t.dueDate?.startsWith(monthKey + '-'));

  const changeMonth = (offset) => {
    setOverflowDate(null);
    setDate(d => new Date(d.getFullYear(), d.getMonth() + offset, 1));
  };

  return (
    <div ref={scheduleRef} className="flex flex-col h-full min-w-0" inert={taskDetailOpen ? '' : undefined} aria-hidden={taskDetailOpen || undefined}>
      <div className="flex items-center flex-wrap gap-x-3 gap-y-2 px-4 md:px-6 py-3 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 flex-shrink-0">
        <ViewSwitcher />
        <div className="flex items-center gap-2">
          <button onClick={() => changeMonth(-1)} aria-label="Previous month" className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400 transition-colors"><ChevronLeft size={16} /></button>
          <DatePicker value={format(date, 'yyyy-MM-dd')} placeholder="Schedule month" monthOnly compact
            onChange={value => { setOverflowDate(null); setDate(parseISO(value)); }} />
          <button onClick={() => changeMonth(1)} aria-label="Next month" className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400 transition-colors"><ChevronRight size={16} /></button>
        </div>
        <button ref={todayRef} onClick={() => { setOverflowDate(null); setDate(new Date()); }} className="px-3 py-1.5 text-xs bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors font-medium">Today</button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 md:px-6 py-4">
        {!hasMonthTasks ? (
          <div className="h-full flex items-center justify-center" role="status">
            <EmptyState
              icon={Calendar}
              title={monthHasUnfilteredTasks ? 'No matching scheduled tasks' : 'No scheduled tasks this month'}
              description={monthHasUnfilteredTasks
                ? `Tasks in ${format(date, 'MMMM yyyy')} are hidden by your search or filters. Change them to see scheduled tasks.`
                : `There are no tasks due in ${format(date, 'MMMM yyyy')}. Choose another month or add due dates to your tasks.`}
            />
          </div>
        ) : mobile ? (
          <div role="region" aria-label="Schedule agenda" className="space-y-5">
            {monthDays.map(key => (
              <section key={key} aria-labelledby={`agenda-${key}`}>
                <h2 id={`agenda-${key}`} className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                  <time dateTime={key}>{format(parseISO(key), 'EEEE, MMMM d')}{isToday(parseISO(key)) ? ' · Today' : ''}</time>
                </h2>
                <ScheduleTaskList tasks={byDay[key]} priorities={state.priorities} onTaskClick={openTask} />
              </section>
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-7 mb-1">
              {DOW.map(d => (
                <div key={d} className="text-center text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider py-2">{d}</div>
              ))}
            </div>
            <div role="region" aria-label="Month calendar" className="grid grid-cols-7 gap-px bg-gray-100 dark:bg-gray-800 rounded-2xl overflow-hidden border border-gray-100 dark:border-gray-800">
              {calDays.map(day => {
                const key = format(day, 'yyyy-MM-dd');
                const dayTasks = byDay[key] || [];
                const inMonth = isSameMonth(day, date);
                return (
                  <div key={key} className={`min-h-24 min-w-0 p-2 ${inMonth ? 'bg-white dark:bg-gray-900' : 'bg-gray-50 dark:bg-gray-800/50'}`}>
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold mb-1 ${
                      isToday(day) ? 'bg-blue-600 text-white' : inMonth ? 'text-gray-700 dark:text-gray-300' : 'text-gray-500 dark:text-gray-400'
                    }`}>
                      <time dateTime={key}>{format(day, 'd')}</time>
                    </div>
                    <div className="space-y-0.5">
                      {dayTasks.slice(0, 3).map(task => {
                        const priority = state.priorities[task.priority];
                        const c = safeColor(priority?.color || '#9ca3af');
                        return (
                          <button key={task.id} onClick={event => openTask(task, event.currentTarget)} aria-label={taskName(task, priority)} title={task.title}
                            className={`w-full text-left px-1.5 py-0.5 rounded text-[10px] font-medium truncate hover:bg-gray-50 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-100 ${task.completed ? 'line-through' : ''}`}
                            style={{ backgroundColor: c + '20', border: `1px solid ${c}40`, borderLeft: `3px solid ${c}` }}>
                            {task.title}
                          </button>
                        );
                      })}
                      {dayTasks.length > 3 && (
                        <button onClick={event => { overflowTriggerRef.current = event.currentTarget; setOverflowDate(key); }}
                          aria-label={`${dayTasks.length - 3} more tasks for ${format(day, 'MMMM d, yyyy')}`}
                          aria-haspopup="dialog"
                          className="text-[10px] text-gray-500 dark:text-gray-400 px-1 py-0.5 rounded hover:bg-gray-50 dark:hover:bg-gray-800 underline underline-offset-2">
                          +{dayTasks.length - 3} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-4 mt-4 flex-wrap">
              {getPriorities().map(p => (
                <div key={p.id} className="flex items-center gap-1.5">
                  <div className="w-3 h-3 rounded-full" style={{ backgroundColor: safeColor(p.color) }} />
                  <span className="text-xs text-gray-500 dark:text-gray-400">{p.name}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Keep this list mounted beneath the task drawer. Its focused task
          button is the drawer's return target; Escape closes one layer at a
          time via the shared overlay stack. Modal restores the overflow trigger. */}
      <Modal open={!!overflowDate} onClose={() => setOverflowDate(null)}
        title={overflowDate ? `Tasks for ${format(parseISO(overflowDate), 'MMMM d, yyyy')}` : ''}>
        <div className="p-4">
          <ScheduleTaskList tasks={byDay[overflowDate] || []} priorities={state.priorities} onTaskClick={openTask} />
          {overflowDate && !byDay[overflowDate]?.length && <p className="text-sm text-gray-500 dark:text-gray-400">No matching tasks remain on this date.</p>}
        </div>
      </Modal>
    </div>
  );
}
