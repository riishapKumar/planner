import { useState } from 'react';
import { Plus, Trash2, Edit3, ChevronUp, ChevronDown } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { generateId } from '../../utils/helpers';
import { LABEL_COLORS } from '../../utils/colors';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { PriorityBadge } from '../ui/PriorityBadge';

export function PrioritiesPanel({ open, onClose, toast }) {
  const { state, dispatch, getPriorities } = usePlanner();
  const { tasks, priorities } = state;
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(LABEL_COLORS[0]);
  const [deleteId, setDeleteId] = useState(null);

  const list = getPriorities();
  const deleteTarget = deleteId ? priorities[deleteId] : null;
  const deleteUsageCount = deleteId ? Object.values(tasks).filter(t => t.priority === deleteId).length : 0;
  const deleteFallback = list.find(p => p.id !== deleteId);

  const resetForm = () => { setEditingId(null); setName(''); setColor(LABEL_COLORS[0]); };

  const startEdit = (p) => { setEditingId(p.id); setName(p.name); setColor(p.color || LABEL_COLORS[0]); };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editingId) {
      dispatch({ type: 'UPDATE_PRIORITY', payload: { id: editingId, name: name.trim(), color } });
      toast('Priority updated', 'success');
    } else {
      dispatch({ type: 'CREATE_PRIORITY', payload: { id: generateId(), name: name.trim(), color, order: list.length } });
      toast('Priority added', 'success');
    }
    resetForm();
  };

  const move = (idx, dir) => {
    const arr = [...list];
    const j = idx + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[idx], arr[j]] = [arr[j], arr[idx]];
    dispatch({ type: 'REORDER_PRIORITIES', payload: arr.map(p => p.id) });
  };

  const handleDelete = (id) => {
    dispatch({ type: 'DELETE_PRIORITY', payload: id });
    toast('Priority deleted', 'info');
    if (editingId === id) resetForm();
  };

  return (
    <Modal open={open} onClose={onClose} title="Priorities" size="sm">
      <div className="p-6">
        {/* Add / edit form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 mb-6 p-3 bg-gray-50 dark:bg-gray-800 rounded-xl">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">{editingId ? 'Edit Priority' : 'New Priority'}</p>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Priority name" aria-label="Priority name"
            className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <div className="flex flex-wrap gap-1.5 py-1">
            {LABEL_COLORS.map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Set priority color ${c}`}
                className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-110 ${color === c ? 'border-gray-800 dark:border-white scale-110' : 'border-transparent'}`}
                style={{ backgroundColor: c }} />
            ))}
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={!name.trim()}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors">
              {editingId ? 'Save changes' : <><Plus size={14} /> Add Priority</>}
            </button>
            {editingId && (
              <button type="button" onClick={resetForm}
                className="px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors">
                Cancel
              </button>
            )}
          </div>
        </form>

        {/* Priority list (in display order) */}
        <div className="space-y-2">
          {list.map((p, idx) => (
            <div key={p.id} className={`flex items-center gap-2 p-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 group ${editingId === p.id ? 'ring-2 ring-blue-500/40' : ''}`}>
              <div className="flex flex-col">
                <button onClick={() => move(idx, -1)} disabled={idx === 0} aria-label={`Move ${p.name} up`}
                  className="text-gray-300 hover:text-gray-600 dark:hover:text-gray-300 disabled:opacity-30 disabled:cursor-not-allowed">
                  <ChevronUp size={14} />
                </button>
                <button onClick={() => move(idx, 1)} disabled={idx === list.length - 1} aria-label={`Move ${p.name} down`}
                  className="text-gray-300 hover:text-gray-600 dark:hover:text-gray-300 disabled:opacity-30 disabled:cursor-not-allowed">
                  <ChevronDown size={14} />
                </button>
              </div>
              <PriorityBadge priority={p} />
              <div className="flex-1" />
              <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all">
                <button onClick={() => startEdit(p)} aria-label={`Edit ${p.name}`}
                  className="p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 text-gray-400 hover:text-blue-600 transition-colors">
                  <Edit3 size={14} />
                </button>
                <button onClick={() => setDeleteId(p.id)} disabled={list.length === 1} aria-label={`Delete ${p.name}`}
                  className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 disabled:opacity-30 disabled:cursor-not-allowed transition-colors">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-3">Order here sets the order in pickers and filters. Deleting a priority reassigns its tasks to the first one.</p>
      </div>
      <ConfirmDialog
        open={!!deleteId} onClose={() => setDeleteId(null)} onConfirm={() => handleDelete(deleteId)}
        title="Delete priority?"
        message={deleteTarget ? `Delete "${deleteTarget.name}"? ${deleteUsageCount} task(s) using it will be reassigned to "${deleteFallback?.name ?? ''}".` : ''}
      />
    </Modal>
  );
}
