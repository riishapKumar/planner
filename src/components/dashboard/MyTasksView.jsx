import { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Clock, AlertCircle, Calendar, CalendarClock, CheckSquare } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { formatDate, isOverdue, isToday, parseISO } from '../../utils/dates';
import { EmptyState } from '../ui/EmptyState';
import { PriorityBadge } from '../ui/PriorityBadge';
import { bucketByDue } from '../../utils/dueGroups';
import { generateId } from '../../utils/helpers';

function TaskRow({ task, plan, bucket, onTaskClick }) {
  const { dispatch, state } = usePlanner();
  const priority = state.priorities[task.priority];
  const overdue = isOverdue(task.dueDate);
  const todayDue = task.dueDate && !overdue && isToday(parseISO(task.dueDate));

  return (
    // Two sibling controls, not a button inside a button: making the whole row
    // interactive nested the complete toggle inside it, which is invalid and
    // meant Enter on the toggle opened the task instead of completing it.
    <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-xl group transition-colors">
      <button onClick={e => {
        e.stopPropagation();
        if (task.completed) {
          dispatch({ type: 'UPDATE_TASK', payload: { id: task.id, completed: false } });
        } else {
          // Recurrence-aware complete (handles non-recurring tasks too).
          dispatch({ type: 'COMPLETE_RECURRING_TASK', payload: { id: task.id, nextId: generateId() } });
        }
      }}
        aria-label={task.completed ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`}
        className="flex-shrink-0 text-gray-500 dark:text-gray-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors">
        {task.completed ? <CheckCircle2 size={18} className="text-green-600 dark:text-green-400" /> : <Circle size={18} />}
      </button>
      <button
        type="button"
        onClick={() => onTaskClick(task)}
        aria-label={`Open task: ${task.title}`}
        className="flex-1 min-w-0 text-left cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <p className={`text-sm font-medium ${task.completed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-800 dark:text-gray-200'}`}>{task.title}</p>
        <div className="flex items-center gap-2 mt-0.5">
          {plan && (
            <span className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: plan.color }} />
              {plan.name}
            </span>
          )}
          {bucket && <span className="text-[11px] text-gray-500 dark:text-gray-400">· {bucket.name}</span>}
        </div>
      </button>
      <div className="flex items-center gap-2 flex-shrink-0">
        <PriorityBadge priority={priority} showDot={false} />
        {task.dueDate && (
          <span className={`text-[11px] font-medium ${overdue ? 'text-red-700 dark:text-red-300' : todayDue ? 'text-orange-700 dark:text-orange-300' : 'text-gray-500 dark:text-gray-400'}`}>
            {formatDate(task.dueDate)}
          </span>
        )}
      </div>
    </div>
  );
}

function Section({ title, icon, tasks, plans, buckets, onTaskClick, accent = '', total = tasks.length }) {
  if (tasks.length === 0) return null;
  return (
    <div className="mb-6">
      <div className={`flex items-center gap-2 px-2 mb-2`}>
        <span className={accent}>{icon}</span>
        <h2 className={`text-sm font-semibold ${accent || 'text-gray-700 dark:text-gray-300'}`}>{title}</h2>
        {/* One style for every section. The accent tints the digits only —
            `bg-current` previously painted the background the same colour as
            the text and then faded the whole chip, so the count was invisible. */}
        <span className={`text-xs px-2 py-0.5 rounded-full font-medium bg-gray-100 dark:bg-gray-800 ${accent || 'text-gray-600 dark:text-gray-300'}`}>{total}</span>
      </div>
      <div className="space-y-0.5">
        {tasks.map(t => (
          <TaskRow key={t.id} task={t} plan={plans[t.planId]} bucket={buckets[t.bucketId]} onTaskClick={onTaskClick} />
        ))}
      </div>
    </div>
  );
}

export function MyTasksView({ onTaskClick }) {
  const { state, dispatch, applyFilters } = usePlanner();
  const { tasks, plans, buckets } = state;
  const [completedLimit, setCompletedLimit] = useState(20);

  // Respect the global search/filters, and hide tasks whose PLAN is archived
  // (they're not reachable from the sidebar, so surfacing them here strands
  // the user on an archived plan when clicked).
  const activeTasks = useMemo(
    () => Object.values(tasks).filter(t => !t.archived && !plans[t.planId]?.archived),
    [tasks, plans]);
  const allTasks = useMemo(() => applyFilters(activeTasks), [activeTasks, applyFilters]);

  const groups = useMemo(
    () => bucketByDue(allTasks.filter(t => !t.completed), new Date()),
    [allTasks]);

  const incompleteCount = groups.overdue.length + groups.today.length + groups.thisWeek.length + groups.later.length + groups.noDate.length;

  const completed = useMemo(() =>
    allTasks.filter(t => t.completed).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [allTasks]);

  const total = allTasks.length;
  const doneCount = allTasks.filter(t => t.completed).length;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-8 py-6 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 flex-shrink-0">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-1">My Tasks</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">All tasks across all plans</p>
        {total > 0 && (
          <div className="flex items-center gap-3 mt-3">
            <div className="flex-1 max-w-48 h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
              <div className="h-full bg-gradient-to-r from-blue-500 to-violet-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-sm text-gray-600 dark:text-gray-400 font-medium">{doneCount}/{total} done · {pct}%</span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-8 py-6">
        {total === 0 ? (
          <EmptyState
            icon={CheckSquare}
            title={activeTasks.length ? 'No tasks match your filters' : 'No tasks yet'}
            description={activeTasks.length ? 'Try another search or clear your filters to see existing tasks.' : 'Create a plan and start adding tasks to see them here.'}
            action={activeTasks.length ? { label: 'Clear filters', onClick: () => dispatch({ type: 'CLEAR_FILTERS' }) } : undefined}
          />
        ) : (
          <>
            {incompleteCount === 0 && (
              <EmptyState
                icon={CheckCircle2}
                title="You're all caught up"
                description="No incomplete tasks right now — nice work!"
              />
            )}
            <Section title="Overdue" icon={<AlertCircle size={15} />} tasks={groups.overdue} plans={plans} buckets={buckets} onTaskClick={onTaskClick} accent="text-red-700 dark:text-red-300" />
            <Section title="Today" icon={<Clock size={15} />} tasks={groups.today} plans={plans} buckets={buckets} onTaskClick={onTaskClick} accent="text-orange-700 dark:text-orange-300" />
            <Section title="This Week" icon={<Calendar size={15} />} tasks={groups.thisWeek} plans={plans} buckets={buckets} onTaskClick={onTaskClick} accent="text-blue-700 dark:text-blue-300" />
            <Section title="Later" icon={<CalendarClock size={15} />} tasks={groups.later} plans={plans} buckets={buckets} onTaskClick={onTaskClick} accent="text-violet-700 dark:text-violet-300" />
            <Section title="No Due Date" icon={<Circle size={15} />} tasks={groups.noDate} plans={plans} buckets={buckets} onTaskClick={onTaskClick} />
            <Section title="Completed" icon={<CheckCircle2 size={15} />} tasks={completed.slice(0, completedLimit)} total={completed.length} plans={plans} buckets={buckets} onTaskClick={onTaskClick} accent="text-green-700 dark:text-green-300" />
            {completed.length > completedLimit && (
              <button onClick={() => setCompletedLimit(limit => limit + 20)} className="px-3 py-2 text-sm font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg">
                Show more completed tasks ({completed.length - completedLimit} remaining)
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
