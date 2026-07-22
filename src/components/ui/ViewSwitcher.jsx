import { LayoutGrid, GanttChartSquare, Calendar } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';

const VIEWS = [
  { id: 'board', icon: LayoutGrid, label: 'Board' },
  { id: 'gantt', icon: GanttChartSquare, label: 'Gantt' },
  { id: 'schedule', icon: Calendar, label: 'Schedule' },
];

// The Board/Gantt/Schedule pill group, shared by all three views so a11y and
// responsive behavior can't drift between copies.
export function ViewSwitcher() {
  const { state, dispatch } = usePlanner();
  const { currentView } = state;

  return (
    <div role="group" aria-label="Switch view" className="flex items-center bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
      {VIEWS.map(v => (
        <button
          key={v.id}
          onClick={() => dispatch({ type: 'SET_VIEW', payload: v.id })}
          aria-pressed={currentView === v.id}
          aria-label={v.label}
          title={v.label}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${currentView === v.id ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}
        >
          <v.icon size={14} /> <span className="hidden sm:inline">{v.label}</span>
        </button>
      ))}
    </div>
  );
}
