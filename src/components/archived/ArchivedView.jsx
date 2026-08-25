import { useState } from 'react';
import { Archive, RotateCcw, Trash2, LayoutDashboard, CheckSquare } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { formatDate } from '../../utils/dates';
import { PriorityBadge } from '../ui/PriorityBadge';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';

export function ArchivedView({ toast }) {
  const { state, dispatch, getArchivedPlans, getArchivedTasks } = usePlanner();
  const { plans, buckets } = state;
  const archivedPlans = getArchivedPlans();
  const archivedTasks = getArchivedTasks();
  const [deletePlan, setDeletePlan] = useState(null);
  const [deleteTask, setDeleteTask] = useState(null);

  const planBucketCount = (planId) => Object.values(buckets).filter(b => b.planId === planId).length;
  const planTaskCount = (planId) => Object.values(state.tasks).filter(t => t.planId === planId).length;

  const isEmpty = archivedPlans.length === 0 && archivedTasks.length === 0;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-8 py-6 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 flex-shrink-0">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-1 flex items-center gap-2">
          <Archive size={22} className="text-gray-400" /> Archived
        </h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">Restore items to bring them back, or delete them permanently</p>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-8 py-6">
        {isEmpty ? (
          <EmptyState
            icon={Archive}
            title="Nothing archived"
            description="Archived plans and tasks will appear here. Archive an item to hide it from your boards without deleting it."
          />
        ) : (
          <>
            {/* Archived Plans */}
            {archivedPlans.length > 0 && (
              <div className="mb-8">
                <div className="flex items-center gap-2 px-2 mb-2">
                  <LayoutDashboard size={15} className="text-gray-400" />
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Plans</h3>
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800">{archivedPlans.length}</span>
                </div>
                <div className="space-y-2">
                  {archivedPlans.map(plan => (
                    <div key={plan.id} className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-700 group">
                      <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: plan.color }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{plan.name}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{planBucketCount(plan.id)} bucket(s) · {planTaskCount(plan.id)} task(s)</p>
                      </div>
                      <button onClick={() => { dispatch({ type: 'UNARCHIVE_PLAN', payload: plan.id }); toast('Plan restored', 'success'); }}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors">
                        <RotateCcw size={13} /> Restore
                      </button>
                      <button onClick={() => setDeletePlan(plan)}
                        className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-500 dark:text-gray-500 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-300 dark:hover:text-red-400 transition-colors" title="Delete permanently">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Archived Tasks */}
            {archivedTasks.length > 0 && (
              <div className="mb-6">
                <div className="flex items-center gap-2 px-2 mb-2">
                  <CheckSquare size={15} className="text-gray-400" />
                  <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Tasks</h3>
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800">{archivedTasks.length}</span>
                </div>
                <div className="space-y-1">
                  {archivedTasks.map(task => {
                    const plan = plans[task.planId];
                    const bucket = buckets[task.bucketId];
                    const priority = state.priorities[task.priority];
                    return (
                      <div key={task.id} className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-700 group">
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-medium text-gray-800 dark:text-gray-200 truncate ${task.completed ? 'line-through text-gray-500 dark:text-gray-400' : ''}`}>{task.title}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            {plan && (
                              <span className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: plan.color }} />
                                {plan.name}
                              </span>
                            )}
                            {bucket && <span className="text-[11px] text-gray-500 dark:text-gray-400">· {bucket.name}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <PriorityBadge priority={priority} showDot={false} />
                          {task.dueDate && <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">{formatDate(task.dueDate)}</span>}
                        </div>
                        <button onClick={() => { dispatch({ type: 'UNARCHIVE_TASK', payload: task.id }); toast('Task restored', 'success'); }}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition-colors">
                          <RotateCcw size={13} /> Restore
                        </button>
                        <button onClick={() => setDeleteTask(task)}
                          className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-500 dark:text-gray-500 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-300 dark:hover:text-red-400 transition-colors" title="Delete permanently">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={!!deletePlan} onClose={() => setDeletePlan(null)}
        onConfirm={() => { dispatch({ type: 'DELETE_PLAN', payload: deletePlan.id }); toast('Plan deleted', 'info'); }}
        title="Delete plan permanently?"
        message={deletePlan ? `Delete "${deletePlan.name}"? This will permanently delete ${planBucketCount(deletePlan.id)} bucket(s) and ${planTaskCount(deletePlan.id)} task(s). This cannot be undone except via Ctrl+Z.` : ''}
      />
      <ConfirmDialog
        open={!!deleteTask} onClose={() => setDeleteTask(null)}
        onConfirm={() => { dispatch({ type: 'DELETE_TASK', payload: deleteTask.id }); toast('Task deleted', 'info'); }}
        title="Delete task permanently?"
        message={deleteTask ? `"${deleteTask.title}" will be permanently deleted.` : ''}
      />
    </div>
  );
}
