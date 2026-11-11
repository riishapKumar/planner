import { useState, useRef, useEffect } from 'react';
import { Plus, Trash2, Edit3, ChevronRight, CheckSquare, Palette, Archive, X, Upload } from 'lucide-react';
import { usePlanner } from '../../context/PlannerContext';
import { generateId } from '../../utils/helpers';
import { PLAN_COLORS, safeColor, foregroundFor } from '../../utils/colors';
import { ColorSwatchGroup } from '../ui/ColorSwatchGroup';
import { validatePlanBundle, transformPlanBundle } from '../../utils/planTransfer';
import { Modal } from '../ui/Modal';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useEscapeClose } from '../../hooks/useEscapeClose';

function ProgressRing({ pct, color, size = 32 }) {
  const r = 12, cx = 16, cy = 16;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="currentColor" strokeWidth="3" className="text-gray-200 dark:text-gray-700" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth="3"
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cy})`} />
      <text x={cx} y={cy + 4} textAnchor="middle" fontSize="8" fontWeight="600" fill={color}>{pct}%</text>
    </svg>
  );
}

function CreatePlanModal({ open, onClose, onAdd, onImport, plan, onSave }) {
  const isEdit = !!plan;
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [color, setColor] = useState(PLAN_COLORS[0].value);
  const fileRef = useRef(null);

  useEffect(() => {
    if (open) {
      setName(plan?.name || '');
      setDesc(plan?.description || '');
      setColor(plan?.color || PLAN_COLORS[0].value);
    }
  }, [open, plan]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (isEdit) onSave({ name: name.trim(), description: desc.trim(), color });
    else onAdd(name.trim(), desc.trim(), color);
    onClose();
  };

  const handleFile = async (e) => {
    const file = e.target.files[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    const ok = await onImport(file);
    if (ok) onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? 'Edit Plan' : 'Create New Plan'} size="sm">
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div>
          <label htmlFor="plan-name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Plan name</label>
          <input id="plan-name" value={name} onChange={e => setName(e.target.value)} autoFocus
            className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="e.g. Q2 Roadmap" />
        </div>
        <div>
          <label htmlFor="plan-desc" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Description</label>
          <textarea id="plan-desc" value={desc} onChange={e => setDesc(e.target.value)} rows={2}
            className="w-full px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            placeholder="Optional description" />
        </div>
        <div>
          <p className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Color</p>
          <ColorSwatchGroup colors={PLAN_COLORS} value={color} onChange={setColor} label="Plan colour" size="lg" />
        </div>
        <div className="flex gap-3 justify-end pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg transition-colors">Cancel</button>
          <button type="submit" disabled={!name.trim()} className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors">{isEdit ? 'Save' : 'Create Plan'}</button>
        </div>
      </form>

      {/* Import alternative (create mode only) */}
      {!isEdit && (
      <div className="px-6 pb-6 -mt-2">
        <div className="flex items-center gap-3 mb-3">
          <div className="flex-1 h-px bg-gray-100 dark:bg-gray-800" />
          <span className="text-[11px] text-gray-500 dark:text-gray-400 uppercase tracking-wider">or</span>
          <div className="flex-1 h-px bg-gray-100 dark:bg-gray-800" />
        </div>
        <button type="button" onClick={() => fileRef.current?.click()}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
          <Upload size={14} /> Import plan from file
        </button>
        <input ref={fileRef} type="file" accept=".json" aria-label="Import plan from file" className="hidden" onChange={handleFile} />
      </div>
      )}
    </Modal>
  );
}

export function Sidebar({ toast, mobileOpen, onClose }) {
  const { state, dispatch, getPlanStats, getArchivedPlans, getArchivedTasks } = usePlanner();
  const { plans, buckets, tasks, currentPlanId, sidebarCollapsed, currentView } = state;
  const [createOpen, setCreateOpen] = useState(false);
  const [editPlanId, setEditPlanId] = useState(null);
  const [deleteId, setDeleteId] = useState(null);

  // normalizeState guarantees createdAt is a string on load; the fallbacks keep
  // a sort from being the thing that takes the whole app down regardless.
  const planList = Object.values(plans).filter(p => !p.archived)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  const archivedCount = getArchivedPlans().length + getArchivedTasks().length;

  const handleCreate = (name, desc, color) => {
    const id = generateId();
    dispatch({ type: 'CREATE_PLAN', payload: { id, name, description: desc, color, createdAt: new Date().toISOString() } });
    toast('Plan created', 'success');
  };

  const handleEditPlan = (id, { name, description, color }) => {
    dispatch({ type: 'UPDATE_PLAN', payload: { id, name, description, color } });
    toast('Plan updated', 'success');
  };

  const handleDelete = (id) => {
    dispatch({ type: 'DELETE_PLAN', payload: id });
    toast('Plan deleted', 'info');
  };

  const handleArchive = (id) => {
    dispatch({ type: 'ARCHIVE_PLAN', payload: id });
    toast('Plan archived', 'info');
  };

  // Delete-confirm message with real cascade counts.
  const deletePlanTarget = deleteId ? plans[deleteId] : null;
  const deleteMessage = deletePlanTarget
    ? `Delete "${deletePlanTarget.name}"? This will permanently delete ${Object.values(buckets).filter(b => b.planId === deleteId).length} bucket(s) and ${Object.values(tasks).filter(t => t.planId === deleteId).length} task(s).`
    : '';

  const handleImportPlanFile = async (file) => {
    let bundle;
    try { bundle = JSON.parse(await file.text()); }
    catch { toast("Couldn't read that file.", 'error'); return false; }
    if (!validatePlanBundle(bundle)) { toast("That file isn't a valid plan export.", 'error'); return false; }
    dispatch({ type: 'IMPORT_PLAN', payload: transformPlanBundle(bundle, generateId) });
    toast('Plan imported', 'success');
    return true;
  };

  const closeMobile = () => onClose?.();
  const drawerTrapRef = useFocusTrap(mobileOpen);
  useEscapeClose(mobileOpen, closeMobile);

  // A drawer opened on a narrow screen becomes ordinary navigation at lg.
  // Release its modal role/focus trap when that breakpoint is crossed.
  useEffect(() => {
    if (!mobileOpen) return;
    const query = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (query.matches) onClose?.(); };
    closeOnDesktop();
    query.addEventListener('change', closeOnDesktop);
    return () => query.removeEventListener('change', closeOnDesktop);
  }, [mobileOpen, onClose]);

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && <div aria-hidden="true" className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={closeMobile} />}

      {/* Desktop collapsed rail — rendered only when collapsed, and only on lg */}
      {sidebarCollapsed && (
        <div className="hidden lg:flex w-14 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex-col items-center py-4 gap-3 flex-shrink-0">
          <button onClick={() => dispatch({ type: 'TOGGLE_SIDEBAR' })} aria-label="Expand sidebar" className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 transition-colors">
            <ChevronRight size={18} />
          </button>
          {planList.map(plan => (
            <button key={plan.id} onClick={() => dispatch({ type: 'SET_CURRENT_PLAN', payload: plan.id })}
              className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-all hover:scale-110 ${currentPlanId === plan.id ? 'ring-2 ring-offset-2 ring-blue-500' : ''}`}
              style={{ backgroundColor: safeColor(plan.color), color: foregroundFor(plan.color) }} title={plan.name}>
              {plan.name[0]}
            </button>
          ))}
          <button onClick={() => setCreateOpen(true)} className="w-9 h-9 rounded-full border-2 border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center text-gray-500 dark:text-gray-400 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors" title="New Plan" aria-label="New plan">
            <Plus size={16} />
          </button>
          <button onClick={() => dispatch({ type: 'SET_VIEW', payload: 'archived' })}
            className={`mt-auto w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${currentView === 'archived' ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
            title={`Archived${archivedCount > 0 ? ` (${archivedCount})` : ''}`} aria-label={`Archived${archivedCount > 0 ? ` (${archivedCount})` : ''}`}>
            <Archive size={16} />
          </button>
        </div>
      )}

      {/* Full sidebar — off-canvas drawer on mobile, static on lg when expanded */}
      <div ref={drawerTrapRef} role={mobileOpen ? 'dialog' : undefined} aria-modal={mobileOpen ? true : undefined} aria-label="Plans navigation" tabIndex={-1}
        data-closed={!mobileOpen}
        className={`drawer fixed inset-y-0 left-0 z-40 w-64 transform focus:outline-none
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
        lg:static lg:z-auto lg:translate-x-0 lg:transition-none ${sidebarCollapsed ? 'lg:hidden' : 'lg:flex'}
        flex flex-col flex-shrink-0 overflow-hidden h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800`}>
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Plans</span>
        <div className="flex items-center gap-1">
          <button onClick={() => setCreateOpen(true)} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 hover:text-blue-600 transition-colors" title="New Plan (Ctrl+N)" aria-label="New plan">
            <Plus size={15} />
          </button>
          <button onClick={() => dispatch({ type: 'TOGGLE_SIDEBAR' })} className="hidden lg:block p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 transition-colors" title="Collapse sidebar" aria-label="Collapse sidebar">
            <ChevronRight size={15} className="rotate-180" />
          </button>
          <button onClick={closeMobile} className="lg:hidden p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 transition-colors" aria-label="Close sidebar">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin py-2">
        {/* My Tasks */}
        <button
          onClick={() => { dispatch({ type: 'SET_VIEW', payload: 'mytasks' }); closeMobile(); }}
          className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors group ${currentView === 'mytasks' ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'}`}
        >
          <CheckSquare size={16} className={currentView === 'mytasks' ? 'text-blue-600' : 'text-gray-400'} />
          <span className="text-sm font-medium">My Tasks</span>
        </button>

        <div className="mt-1 px-4 py-1">
          <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">My Plans</span>
        </div>

        {planList.map(plan => {
          const stats = getPlanStats(plan.id);
          const active = currentPlanId === plan.id && currentView !== 'mytasks';
          return (
            <div key={plan.id} className="group relative">
              <button
                onClick={() => { dispatch({ type: 'SET_CURRENT_PLAN', payload: plan.id }); closeMobile(); }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${active ? 'bg-blue-50 dark:bg-blue-900/20' : 'hover:bg-gray-50 dark:hover:bg-gray-800'}`}
              >
                <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: plan.color }} />
                <span className={`text-sm flex-1 truncate font-medium ${active ? 'text-blue-700 dark:text-blue-400' : 'text-gray-700 dark:text-gray-300'}`}>{plan.name}</span>
                {stats.overdue > 0 ? (
                  <span className="flex-shrink-0 min-w-4 h-4 px-1 rounded-full bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300 text-[10px] font-bold flex items-center justify-center" title={`${stats.overdue} overdue`}>{stats.overdue}</span>
                ) : stats.dueToday > 0 ? (
                  <span className="flex-shrink-0 min-w-4 h-4 px-1 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-[10px] font-bold flex items-center justify-center" title={`${stats.dueToday} due today`}>{stats.dueToday}</span>
                ) : null}
                <div className="flex-shrink-0">
                  <ProgressRing pct={stats.pct} color={plan.color} size={28} />
                </div>
              </button>
              <div className="absolute right-1 top-1/2 -translate-y-1/2 flex sm:hidden sm:group-hover:flex sm:group-focus-within:flex items-center gap-0.5 bg-white dark:bg-gray-800 rounded shadow-sm border border-gray-100 dark:border-gray-700 px-1">
                <button onClick={(e) => { e.stopPropagation(); setEditPlanId(plan.id); }} className="p-1 text-gray-500 dark:text-gray-400 hover:text-blue-700 dark:hover:text-blue-300 rounded transition-colors" title="Edit plan" aria-label={`Edit ${plan.name}`}>
                  <Edit3 size={12} />
                </button>
                <button onClick={(e) => { e.stopPropagation(); handleArchive(plan.id); }} className="p-1 text-gray-500 dark:text-gray-400 hover:text-amber-700 dark:hover:text-amber-300 rounded transition-colors" title="Archive" aria-label={`Archive ${plan.name}`}>
                  <Archive size={12} />
                </button>
                <button onClick={(e) => { e.stopPropagation(); setDeleteId(plan.id); }} className="p-1 text-gray-500 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-300 rounded transition-colors" title="Delete" aria-label={`Delete ${plan.name}`}>
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          );
        })}

        {planList.length === 0 && (
          <div className="px-4 py-8 text-center">
            <Palette size={32} className="mx-auto text-gray-300 dark:text-gray-600 mb-2" />
            <p className="text-sm text-gray-500 dark:text-gray-400">No plans yet</p>
            <button onClick={() => setCreateOpen(true)} className="mt-2 text-sm text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium">Create one</button>
          </div>
        )}
      </div>

      {/* Archived nav */}
      <div className="border-t border-gray-100 dark:border-gray-800 p-2">
        <button
          onClick={() => { dispatch({ type: 'SET_VIEW', payload: 'archived' }); closeMobile(); }}
          className={`w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left transition-colors ${currentView === 'archived' ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'}`}
        >
          <Archive size={16} className={currentView === 'archived' ? 'text-blue-600' : 'text-gray-400'} />
          <span className="text-sm font-medium">Archived</span>
          {archivedCount > 0 && (
            <span className="ml-auto text-xs px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 font-medium">{archivedCount}</span>
          )}
        </button>
      </div>
      </div>

      {/* Modals — kept outside the transformed drawer so fixed positioning isn't clipped */}
      <CreatePlanModal open={createOpen} onClose={() => setCreateOpen(false)} onAdd={handleCreate} onImport={handleImportPlanFile} />
      <CreatePlanModal open={!!editPlanId} onClose={() => setEditPlanId(null)} plan={editPlanId ? plans[editPlanId] : null} onSave={(vals) => handleEditPlan(editPlanId, vals)} />
      <ConfirmDialog
        open={!!deleteId} onClose={() => setDeleteId(null)} onConfirm={() => handleDelete(deleteId)}
        title="Delete plan?"
        message={deleteMessage}
      />
    </>
  );
}
