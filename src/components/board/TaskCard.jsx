import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Calendar, CheckCircle2, CheckSquare, Square, Video } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { AvatarStack } from '../ui/AvatarStack';
import { PriorityBadge } from '../ui/PriorityBadge';
import { checklistProgress } from '../../utils/helpers';
import { safeColor, foregroundFor } from '../../utils/colors';
import { formatDate, isOverdue, isToday, parseISO } from '../../utils/dates';

export function TaskCard({ task, onClick, selected = false, onToggleSelect, selectionActive = false, dragDisabled = false }) {
  const { state } = usePlanner();
  const { members, labels: labelMap, priorities } = state;

  // While a column is auto-sorted, position on screen is derived from the sort
  // key, not from `order`. Dragging would write a manual order the user never
  // chose and the card would spring back to its sorted slot, so reordering is
  // switched off until they return to Manual.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'task', task },
    disabled: dragDisabled,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  const assignees = (task.assigneeIds || []).map(id => members[id]).filter(Boolean);
  const priority = priorities[task.priority];
  const accent = task.completed ? '#d1d5db' : (priority?.color || '#9ca3af');
  const overdue = !task.completed && isOverdue(task.dueDate);
  const dueToday = !task.completed && !overdue && task.dueDate && isToday(parseISO(task.dueDate));
  const { done: checkDone, total: checkTotal } = checklistProgress(task);
  const taskLabels = (task.labelIds || []).map(id => labelMap[id]).filter(Boolean);

  const handleActivate = () => { if (selectionActive) onToggleSelect?.(task.id); else onClick(task); };

  return (
    // The checkbox is a SIBLING of the card, not a child. dnd-kit gives the
    // card role="button", and a button inside a button is invalid nesting that
    // axe flags — it was also why Enter on the checkbox used to open the task.
    // The wrapper carries the drag transform so both move together.
    <div ref={setNodeRef} style={style} className={`group relative ${isDragging ? 'z-50' : ''}`}>
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- dnd-kit's {...attributes} supplies role="button" and tabIndex; the rule can't see through the spread */}
      <div
        {...attributes}
        {...listeners}
        onClick={handleActivate}
        onKeyDown={(e) => {
          // Enter opens (or toggles selection); Space (and arrows while
          // dragging) drive the dnd-kit keyboard sensor for reordering.
          if (e.key === 'Enter') { e.preventDefault(); handleActivate(); return; }
          listeners?.onKeyDown?.(e);
        }}
        aria-label={selectionActive ? `Select task: ${task.title}` : `Open task: ${task.title}`}
        className={`overflow-hidden bg-white dark:bg-gray-800 rounded-xl border shadow-sm hover:shadow-md transition-all duration-150 cursor-pointer select-none
          ${selected ? 'border-blue-500 ring-2 ring-blue-500/40' : task.completed ? 'border-gray-200 dark:border-gray-700' : 'border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-600'}
          ${isDragging ? 'shadow-xl rotate-1' : ''}
        `}
      >

      {/* Priority accent line — full width; the card's overflow-hidden clips it to the rounded top */}
      <div className={`h-1 ${task.completed ? 'opacity-40' : ''}`} style={{ backgroundColor: accent }} />

      <div className="p-3">
        {/* Labels */}
        {taskLabels.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2">
            {taskLabels.map(label => (
              <span key={label.id} className="px-1.5 py-0.5 rounded text-[10px] font-medium" style={{ backgroundColor: safeColor(label.color), color: foregroundFor(label.color) }}>
                {label.name}
              </span>
            ))}
          </div>
        )}

        {/* Title */}
        <p className={`text-sm font-medium leading-snug mb-2 ${task.completed ? 'line-through text-gray-500 dark:text-gray-400 flex items-start gap-1' : 'text-gray-900 dark:text-white'}`}>
          {task.completed && <CheckCircle2 size={13} className="mt-0.5 flex-shrink-0 text-green-600 dark:text-green-400" aria-hidden="true" />}
          {task.title}
        </p>

        {/* Bottom row */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Priority badge */}
          <PriorityBadge priority={priority} />

          {/* Due date */}
          {task.dueDate && (
            <span className={`inline-flex items-center gap-1 text-[11px] font-medium
              ${overdue ? 'text-red-600 dark:text-red-400' : dueToday ? 'text-orange-700 dark:text-orange-400' : 'text-gray-500 dark:text-gray-400'}`}
            >
              <Calendar size={10} />
              {overdue ? 'Overdue · ' : dueToday ? 'Today · ' : ''}{formatDate(task.dueDate)}
            </span>
          )}

          {/* Meeting */}
          {task.meeting && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 dark:text-gray-400" title="Has a meeting">
              <Video size={10} />
            </span>
          )}

          {/* Checklist */}
          {checkTotal > 0 && (
            <span className={`text-[11px] font-medium ${checkDone === checkTotal ? 'text-green-700 dark:text-green-400' : 'text-gray-500 dark:text-gray-400'}`}>
              ✓ {checkDone}/{checkTotal}
            </span>
          )}

          <div className="ml-auto">
            <AvatarStack members={assignees} size="xs" />
          </div>
        </div>

        {/* Checklist progress bar */}
        {checkTotal > 0 && (
          <div className="mt-2 h-1 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${(checkDone / checkTotal) * 100}%`, backgroundColor: checkDone === checkTotal ? '#22c55e' : accent }}
            />
          </div>
        )}
      </div>
      </div>

      {/* Selection checkbox — overlays the card but sits outside it in the DOM. */}
      <button
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onToggleSelect?.(task.id); }}
        aria-label={selected ? `Deselect ${task.title}` : `Select ${task.title}`}
        className={`absolute top-1.5 left-1.5 z-20 p-0.5 rounded bg-white/90 dark:bg-gray-800/90 text-gray-500 dark:text-gray-400 hover:text-blue-700 dark:hover:text-blue-300 transition-opacity ${selected || selectionActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'}`}
      >
        {selected ? <CheckSquare size={15} className="text-blue-600" /> : <Square size={15} />}
      </button>
    </div>
  );
}

export function TaskCardOverlay({ task }) {
  const { state } = usePlanner();
  const priority = state.priorities[task.priority];
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border-2 border-blue-400 shadow-2xl p-3 w-72 rotate-2 opacity-95">
      <div className="h-0.5 rounded mb-2" style={{ backgroundColor: priority?.color || '#9ca3af' }} />
      <p className="text-sm font-medium text-gray-900 dark:text-white">{task.title}</p>
    </div>
  );
}
