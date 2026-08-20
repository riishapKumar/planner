import { useState } from 'react';
import { ChevronLeft, ChevronRight, Calendar } from 'lucide-react';
import { format, isSameDay, isSameMonth, isToday, parseISO } from 'date-fns';
import { usePlanner } from '../../context/PlannerContext';
import { getCalendarDays } from '../../utils/dates';
import { safeColor } from '../../utils/colors';
import { EmptyState } from '../ui/EmptyState';
import { ViewSwitcher } from '../ui/ViewSwitcher';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function ScheduleView({ onTaskClick }) {
  const { state, getTasksForPlan, getPriorities, applyFilters } = usePlanner();
  const { currentPlanId } = state;
  const [date, setDate] = useState(new Date());

  const year = date.getFullYear();
  const month = date.getMonth();
  const calDays = getCalendarDays(year, month);
  // Respect the global search/filters like the board does.
  const tasks = applyFilters(getTasksForPlan(currentPlanId));
  const hasDated = tasks.some(t => t.dueDate);

  const getTasksForDay = (day) =>
    tasks.filter(t => t.dueDate && isSameDay(parseISO(t.dueDate), day));

  const prevMonth = () => setDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1));
  const nextMonth = () => setDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1));

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex items-center flex-wrap gap-x-3 gap-y-2 px-6 py-3 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 flex-shrink-0">
        <ViewSwitcher />
        <div className="flex items-center gap-2">
          <button onClick={prevMonth} aria-label="Previous month" className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 transition-colors"><ChevronLeft size={16} /></button>
          <span className="text-sm font-semibold text-gray-800 dark:text-gray-200 min-w-32 text-center">{format(date, 'MMMM yyyy')}</span>
          <button onClick={nextMonth} aria-label="Next month" className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 transition-colors"><ChevronRight size={16} /></button>
        </div>
        <button onClick={() => setDate(new Date())} className="px-3 py-1.5 text-xs bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors font-medium">Today</button>
      </div>

      <div className="flex-1 overflow-auto px-6 py-4">
        {!hasDated ? (
          <div className="h-full flex items-center justify-center">
            <EmptyState
              icon={Calendar}
              title="No scheduled tasks"
              description="Tasks with a due date appear on the calendar. Add due dates to your tasks to see them here."
            />
          </div>
        ) : (
        <>
        {/* Day headers */}
        <div className="grid grid-cols-7 mb-1">
          {DOW.map(d => (
            <div key={d} className="text-center text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider py-2">{d}</div>
          ))}
        </div>

        {/* Calendar grid */}
        <div className="grid grid-cols-7 gap-px bg-gray-100 dark:bg-gray-800 rounded-2xl overflow-hidden border border-gray-100 dark:border-gray-800">
          {calDays.map((day, i) => {
            const dayTasks = getTasksForDay(day);
            const inMonth = isSameMonth(day, date);
            const todayDay = isToday(day);
            return (
              <div key={i} className={`min-h-24 p-2 ${inMonth ? 'bg-white dark:bg-gray-900' : 'bg-gray-50 dark:bg-gray-800/50'}`}>
                <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold mb-1 ${
                  todayDay ? 'bg-blue-600 text-white' : inMonth ? 'text-gray-700 dark:text-gray-300' : 'text-gray-300 dark:text-gray-600'
                }`}>
                  {format(day, 'd')}
                </div>
                <div className="space-y-0.5">
                  {dayTasks.slice(0, 3).map(task => {
                    const c = state.priorities[task.priority]?.color || '#9ca3af';
                    return (
                      <button key={task.id} onClick={() => onTaskClick(task)}
                        className={`w-full text-left px-1.5 py-0.5 rounded text-[10px] font-medium truncate transition-opacity hover:opacity-80 text-gray-800 dark:text-gray-100 ${task.completed ? 'opacity-50 line-through' : ''}`}
                        style={{ backgroundColor: safeColor(c) + '20', border: `1px solid ${safeColor(c)}40`, borderLeft: `3px solid ${safeColor(c)}` }}>
                        {task.title}
                      </button>
                    );
                  })}
                  {dayTasks.length > 3 && (
                    <p className="text-[10px] text-gray-400 dark:text-gray-500 px-1">+{dayTasks.length - 3} more</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Legend */}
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
    </div>
  );
}
