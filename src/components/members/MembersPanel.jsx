import { useState } from 'react';
import { Plus, Trash2, Mail, Edit3, Users } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { generateId } from '../../utils/helpers';
import { MEMBER_COLORS } from '../../utils/colors';
import { Modal } from '../ui/Modal';
import { Avatar } from '../ui/Avatar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';

export function MembersPanel({ open, onClose, toast }) {
  const { state, dispatch } = usePlanner();
  const { members, tasks } = state;
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [color, setColor] = useState(MEMBER_COLORS[0]);
  const [deleteId, setDeleteId] = useState(null);

  const memberList = Object.values(members);
  const deleteTarget = deleteId ? members[deleteId] : null;
  const deleteAssignedCount = deleteId ? Object.values(tasks).filter(t => (t.assigneeIds || []).includes(deleteId)).length : 0;

  const resetForm = () => { setEditingId(null); setName(''); setEmail(''); setColor(MEMBER_COLORS[0]); };

  const startEdit = (m) => { setEditingId(m.id); setName(m.name); setEmail(m.email || ''); setColor(m.color || MEMBER_COLORS[0]); };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editingId) {
      dispatch({ type: 'UPDATE_MEMBER', payload: { id: editingId, name: name.trim(), email: email.trim(), color } });
      toast('Member updated', 'success');
    } else {
      dispatch({ type: 'CREATE_MEMBER', payload: { id: generateId(), name: name.trim(), email: email.trim(), color } });
      toast('Member added', 'success');
    }
    resetForm();
  };

  const handleDelete = (id) => {
    dispatch({ type: 'DELETE_MEMBER', payload: id });
    toast('Member removed', 'info');
    if (editingId === id) resetForm();
  };

  return (
    <Modal open={open} onClose={onClose} title="Team Members" size="sm">
      <div className="p-6">
        {/* Add / edit member form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 mb-6 p-3 bg-gray-50 dark:bg-gray-800 rounded-xl">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1">{editingId ? 'Edit Member' : 'Add Member'}</p>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Full name" aria-label="Member full name"
            className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <input value={email} onChange={e => setEmail(e.target.value)} placeholder="Email (optional)" type="email" aria-label="Member email (optional)"
            className="px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
          <div className="flex flex-wrap gap-1.5 py-1">
            {MEMBER_COLORS.map(c => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Set member color ${c}`}
                className={`w-6 h-6 rounded-full border-2 transition-transform hover:scale-110 ${color === c ? 'border-gray-800 dark:border-white scale-110' : 'border-transparent'}`}
                style={{ backgroundColor: c }} />
            ))}
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={!name.trim()}
              className="flex-1 flex items-center justify-center gap-2 px-3 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors">
              {editingId ? 'Save changes' : <><Plus size={14} /> Add Member</>}
            </button>
            {editingId && (
              <button type="button" onClick={resetForm}
                className="px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors">
                Cancel
              </button>
            )}
          </div>
        </form>

        {/* Member list */}
        <div className="space-y-2">
          {memberList.length === 0 && (
            <EmptyState
              icon={Users}
              title="No members yet"
              description="Add team members above to assign them to tasks."
              className="py-8"
            />
          )}
          {memberList.map(m => (
            <div key={m.id} className={`flex items-center gap-3 p-3 rounded-xl bg-gray-50 dark:bg-gray-800 group ${editingId === m.id ? 'ring-2 ring-blue-500/40' : ''}`}>
              <Avatar name={m.name} color={m.color} size="md" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{m.name}</p>
                {m.email && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1 truncate">
                    <Mail size={10} /> {m.email}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all">
                <button onClick={() => startEdit(m)} aria-label={`Edit ${m.name}`}
                  className="p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 text-gray-400 hover:text-blue-600 transition-colors">
                  <Edit3 size={14} />
                </button>
                <button onClick={() => setDeleteId(m.id)} aria-label={`Remove ${m.name}`}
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
        title="Remove member?"
        message={deleteTarget ? `Remove "${deleteTarget.name}"? They will be unassigned from ${deleteAssignedCount} task(s).` : ''}
      />
    </Modal>
  );
}
