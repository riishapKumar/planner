import { useState } from 'react';
import { Plus, Trash2, Edit3, Tag } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { generateId } from '../../utils/helpers';
import { LABEL_COLORS } from '../../utils/colors';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';

export function LabelsPanel({ open, onClose, toast }) {
  const { state, dispatch } = usePlanner();
  const { labels, tasks } = state;
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(LABEL_COLORS[0]);
  const [deleteId, setDeleteId] = useState(null);

  const labelList = Object.values(labels);
  const deleteTarget = deleteId ? labels[deleteId] : null;
  const deleteUsageCount = deleteId ? Object.values(tasks).filter(t => (t.labelIds || []).includes(deleteId)).length : 0;

  const resetForm = () => { setEditingId(null); setName(''); setColor(LABEL_COLORS[0]); };

  const startEdit = (l) => { setEditingId(l.id); setName(l.name); setColor(l.color || LABEL_COLORS[0]); };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editingId) {
      dispatch({ type: 'UPDATE_LABEL', payload: { id: editingId, name: name.trim(), color } });
      toast('Label updated', 'success');
    } else {
      dispatch({ type: 'CREATE_LABEL', payload: { id: generateId(), name: name.trim(), color } });
      toast('Label created', 'success');
    }
    resetForm();
  };

  const handleDelete = (id) => {
    dispatch({ type: 'DELETE_LABEL', payload: id });
    toast('Label deleted', 'info');
    if (editingId === id) resetForm();
  };

  return (
    <Modal open={open} onClose={onClose} title="Labels" size="sm">
      <div className="p-6">
        {/* Add / edit label form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 mb-6 p-3 bg-gray-50 dark:bg-gray-800 rounded-xl">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">{editingId ? 'Edit Label' : 'New Label'}</p>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Label name" aria-label="Label name"
            className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <div className="flex flex-wrap gap-1.5 py-1">
            {LABEL_COLORS.map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Set label color ${c}`}
                className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-110 ${color === c ? 'border-gray-800 dark:border-white scale-110' : 'border-transparent'}`}
                style={{ backgroundColor: c }} />
            ))}
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={!name.trim()}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors">
              {editingId ? 'Save changes' : <><Plus size={14} /> Create Label</>}
            </button>
            {editingId && (
              <button type="button" onClick={resetForm}
                className="px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors">
                Cancel
              </button>
            )}
          </div>
        </form>

        {/* Label list */}
        <div className="space-y-2">
          {labelList.length === 0 && (
            <EmptyState
              icon={Tag}
              title="No labels yet"
              description="Create labels above to categorize and filter tasks."
              className="py-8"
            />
          )}
          {labelList.map(l => (
            <div key={l.id} className={`flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800 group ${editingId === l.id ? 'ring-2 ring-blue-500/40' : ''}`}>
              <span className="px-2 py-0.5 rounded-full text-xs font-medium text-white truncate" style={{ backgroundColor: l.color }}>{l.name}</span>
              <div className="flex-1" />
              <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all">
                <button onClick={() => startEdit(l)} aria-label={`Edit ${l.name}`}
                  className="p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 text-gray-400 hover:text-blue-600 transition-colors">
                  <Edit3 size={14} />
                </button>
                <button onClick={() => setDeleteId(l.id)} aria-label={`Delete ${l.name}`}
                  className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      <ConfirmDialog
        open={!!deleteId} onClose={() => setDeleteId(null)} onConfirm={() => handleDelete(deleteId)}
        title="Delete label?"
        message={deleteTarget ? `Delete "${deleteTarget.name}"? It will be removed from ${deleteUsageCount} task(s).` : ''}
      />
    </Modal>
  );
}
