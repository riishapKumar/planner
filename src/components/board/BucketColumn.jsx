import { useState } from 'react';
import { SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus, MoreHorizontal, Trash2, Edit3, GripVertical } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { generateId, makeTask, defaultPriorityId } from '../../utils/helpers';
import { BUCKET_COLORS } from '../../utils/colors';
import { TaskCard } from './TaskCard';
import { ConfirmDialog } from '../ui/ConfirmDialog';

function AddTaskInline({ bucketId, planId, onDone }) {
  const { dispatch, state } = usePlanner();
  const [title, setTitle] = useState('');

  const submit = () => {
    if (!title.trim()) { onDone(); return; }
    const tasks = Object.values(state.tasks).filter(t => t.bucketId === bucketId);
    dispatch({
      type: 'CREATE_TASK',
      payload: makeTask({
        id: generateId(), planId, bucketId, title: title.trim(),
        priority: defaultPriorityId(state.priorities), order: tasks.length,
      }),
    });
    onDone();
  };

  return (
    <div className="mt-2">
      <input
        value={title} onChange={e => setTitle(e.target.value)} autoFocus
        onKeyDown={e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') onDone(); }}
        onBlur={submit}
        placeholder="Task title…"
        className="w-full px-3 py-2 text-sm rounded-lg border border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400"
      />
      <p className="text-[10px] text-gray-400 mt-1 px-1">Enter to add · Esc to cancel</p>
    </div>
  );
}

// `tasks` is the FILTERED list this column renders. `totalTaskCount` is how
// many the bucket really holds — deletion removes all of them, so anything
// describing the delete must count from the total, never from what's visible.
export function BucketColumn({ bucket, tasks, totalTaskCount = tasks.length, onTaskClick, toast, selectedIds, onToggleSelect, selectionActive, dragDisabled = false }) {
  const { dispatch } = usePlanner();
  const [addingTask, setAddingTask] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renamingOpen, setRenamingOpen] = useState(false);
  const [renameVal, setRenameVal] = useState(bucket.name);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Deleting takes the whole bucket, so say so — and call out the tasks the
  // active filter is hiding, which would otherwise vanish unannounced.
  const hiddenCount = Math.max(0, totalTaskCount - tasks.length);
  const deleteMessage = `This will delete "${bucket.name}" and all ${totalTaskCount} task${totalTaskCount === 1 ? '' : 's'} inside it`
    + (hiddenCount > 0 ? ` — including ${hiddenCount} hidden by the current filter.` : '.');

  const { setNodeRef, attributes, listeners, transform, transition, isDragging, isOver } = useSortable({
    id: bucket.id,
    data: { type: 'bucket', bucket },
  });

  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };

  const handleDelete = () => {
    dispatch({ type: 'DELETE_BUCKET', payload: bucket.id });
    toast('Bucket deleted', 'info');
  };

  const submitRename = () => {
    if (renameVal.trim() && renameVal.trim() !== bucket.name) {
      dispatch({ type: 'UPDATE_BUCKET', payload: { id: bucket.id, name: renameVal.trim() } });
      toast('Bucket renamed', 'success');
    }
    setRenamingOpen(false);
  };

  const completedCount = tasks.filter(t => t.completed).length;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex flex-col w-72 flex-shrink-0 rounded-2xl transition-colors ${isDragging ? 'z-50' : ''} ${isOver ? 'bg-blue-50 dark:bg-blue-900/10' : 'bg-gray-50 dark:bg-gray-800/50'}`}
    >
      {/* Header */}
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-2">
        <button
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${bucket.name}`}
          className="cursor-grab active:cursor-grabbing touch-none -ml-1 p-0.5 rounded text-gray-300 hover:text-gray-500 dark:text-gray-600 dark:hover:text-gray-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
        >
          <GripVertical size={14} />
        </button>
        <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: bucket.color }} />
        {renamingOpen ? (
          <input
            value={renameVal} onChange={e => setRenameVal(e.target.value)} autoFocus
            onBlur={submitRename}
            onKeyDown={e => { if (e.key === 'Enter') submitRename(); if (e.key === 'Escape') setRenamingOpen(false); }}
            className="flex-1 text-sm font-semibold px-1 py-0.5 rounded border border-blue-400 focus:outline-none bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
          />
        ) : (
          <h3 className="flex-1 text-sm font-semibold text-gray-800 dark:text-gray-200 truncate">{bucket.name}</h3>
        )}
        <span className="text-xs text-gray-400 dark:text-gray-500 font-medium">{tasks.length}</span>
        <div className="relative">
          <button onClick={() => setMenuOpen(o => !o)} aria-label={`Bucket actions for ${bucket.name}`} className="p-1 rounded-md hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600 transition-colors opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
            <MoreHorizontal size={15} />
          </button>
          {menuOpen && (
            <>
              <div aria-hidden="true" className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-7 z-20 bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700 py-1 min-w-44 animate-fade-in">
                <button onClick={() => { setRenamingOpen(true); setMenuOpen(false); }} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700">
                  <Edit3 size={13} /> Rename
                </button>
                {/* Color */}
                <div className="px-3 py-2 border-t border-gray-100 dark:border-gray-700">
                  <p className="text-[10px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1.5">Color</p>
                  <div className="flex flex-wrap gap-1.5">
                    {BUCKET_COLORS.map(c => (
                      <button key={c}
                        onClick={() => { dispatch({ type: 'UPDATE_BUCKET', payload: { id: bucket.id, color: c } }); }}
                        aria-label={`Set bucket color ${c}`}
                        className={`w-5 h-5 rounded-full border-2 transition-transform hover:scale-110 ${bucket.color === c ? 'border-gray-800 dark:border-white scale-110' : 'border-transparent'}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <button onClick={() => { setDeleteOpen(true); setMenuOpen(false); }} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 border-t border-gray-100 dark:border-gray-700">
                  <Trash2 size={13} /> Delete bucket
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {tasks.length > 0 && (
        <div className="mx-3 mb-2 h-1 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all" style={{ width: `${(completedCount / tasks.length) * 100}%`, backgroundColor: bucket.color }} />
        </div>
      )}

      {/* Tasks */}
      <div className="flex-1 overflow-y-auto scrollbar-thin px-3 pb-2 min-h-16">
        <SortableContext items={tasks.map(t => t.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-2">
            {tasks.map(task => (
              <TaskCard key={task.id} task={task} onClick={onTaskClick} dragDisabled={dragDisabled}
                selected={!!selectedIds?.has(task.id)} onToggleSelect={onToggleSelect} selectionActive={selectionActive} />
            ))}
          </div>
        </SortableContext>

        {tasks.length === 0 && !addingTask && (
          <div className="py-6 text-center">
            <p className="text-xs text-gray-400 dark:text-gray-500">No tasks yet</p>
          </div>
        )}

        {addingTask && (
          <AddTaskInline bucketId={bucket.id} planId={bucket.planId} onDone={() => setAddingTask(false)} />
        )}
      </div>

      {/* Add task button */}
      {!addingTask && (
        <button
          onClick={() => setAddingTask(true)}
          className="flex items-center gap-2 mx-3 mb-3 px-3 py-2 text-sm text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-white dark:hover:bg-gray-700 rounded-lg transition-all border border-dashed border-gray-200 dark:border-gray-700 hover:border-blue-300"
        >
          <Plus size={14} />
          Add task
        </button>
      )}

      <ConfirmDialog
        open={deleteOpen} onClose={() => setDeleteOpen(false)} onConfirm={handleDelete}
        title="Delete bucket?" message={deleteMessage}
      />
    </div>
  );
}
