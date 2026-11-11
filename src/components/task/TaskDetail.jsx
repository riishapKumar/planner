import { useState, useEffect, useRef } from 'react';
import { X, Trash2, Plus, AlignLeft, MessageSquare, Circle, CheckCircle2, Edit3, PenLine, Archive, Copy } from 'lucide-react';
import { usePlanner, SCHEMA_VERSION } from '../../context/PlannerContext';
import { LABEL_COLORS, safeColor, foregroundFor } from '../../utils/colors';
import { formatDateFull } from '../../utils/dates';
import { generateId, checklistProgress } from '../../utils/helpers';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DatePicker } from '../ui/DatePicker';
import { CustomSelect } from '../ui/CustomSelect';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { MeetingSection } from './MeetingSection';
import { MemberPicker } from '../ui/MemberPicker';
import { ColorSwatchGroup } from '../ui/ColorSwatchGroup';
import { downloadBackup } from '../../utils/backup';
import { nextOccurrence } from '../../utils/recurrence';

function LabelChip({ label, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium" style={{ backgroundColor: safeColor(label.color), color: foregroundFor(label.color) }}>
      {label.name}
      {onRemove && (
        <button onClick={onRemove} aria-label={`Remove label ${label.name}`} className="hover:opacity-70 ml-0.5"><X size={10} /></button>
      )}
    </span>
  );
}

function ChecklistItem({ item, onToggle, onDelete, onEdit }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(item.text);
  const inputRef = useRef(null);

  useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

  const submit = () => {
    if (val.trim()) onEdit(val.trim());
    setEditing(false);
  };

  return (
    <div className="flex items-center gap-2 py-1 group/item">
      <button
        onClick={() => onToggle(!item.completed)}
        aria-label={`Mark "${item.text}" ${item.completed ? 'incomplete' : 'complete'}`}
        className="flex-shrink-0 text-gray-500 dark:text-gray-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
      >
        {item.completed
          ? <CheckCircle2 size={16} className="text-green-600 dark:text-green-400" />
          : <Circle size={16} className="text-gray-500 dark:text-gray-400" />}
      </button>
      {editing ? (
        <input ref={inputRef} value={val} onChange={e => setVal(e.target.value)}
          onBlur={submit} onKeyDown={e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } }}
          className="flex-1 text-sm px-1 py-0.5 rounded border border-blue-400 focus:outline-none bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
        />
      ) : (
        // A button, not a span: clicking the text starts editing, and that has
        // to work from the keyboard too.
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Edit checklist item "${item.text}"`}
          className={`flex-1 text-sm text-left cursor-text rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${item.completed ? 'line-through text-gray-500 dark:text-gray-400' : 'text-gray-700 dark:text-gray-300'}`}
        >
          {item.text}
        </button>
      )}
      <button onClick={onDelete} aria-label={`Delete checklist item "${item.text}"`} className="opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-all">
        <X size={13} />
      </button>
    </div>
  );
}

// Relative timestamps need the current clock by definition. Kept at module
// scope so the read happens in a plain helper rather than inside a component
// body, where it would be an impure render.
function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function NoteEntry({ note, onEdit, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(note.text);
  const textareaRef = useRef(null);

  useEffect(() => { if (editing) textareaRef.current?.focus(); }, [editing]);

  const submit = () => {
    const trimmed = val.trim();
    if (trimmed && trimmed !== note.text) onEdit(note.id, trimmed);
    else setVal(note.text); // revert if blank or unchanged
    setEditing(false);
  };

  const cancel = () => { setVal(note.text); setEditing(false); };

  return (
    <div className="group/note relative rounded-xl border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-1">
        <div className="w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0">
          {note.authorName.charAt(0).toUpperCase()}
        </div>
        <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">{note.authorName}</span>
        <span className="text-[11px] text-gray-500 dark:text-gray-400">{timeAgo(note.createdAt)}</span>
        {note.edited && (
          <span className="text-[10px] text-gray-500 dark:text-gray-400 italic flex items-center gap-0.5">
            <PenLine size={9} /> edited {timeAgo(note.updatedAt)}
          </span>
        )}
        {/* Actions — visible on hover */}
        {!editing && (
          <div className="ml-auto flex items-center gap-0.5 opacity-0 group-hover/note:opacity-100 focus-within:opacity-100 transition-opacity">
            <button onClick={() => setEditing(true)}
              className="p-1 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/30 text-gray-500 dark:text-gray-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors" title="Edit note">
              <Edit3 size={12} />
            </button>
            <button onClick={() => onDelete(note.id)}
              className="p-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 text-gray-500 dark:text-gray-500 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-300 dark:hover:text-red-400 transition-colors" title="Delete note">
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      <div className="px-3 pb-3 pt-0.5">
        {editing ? (
          <>
            <textarea
              ref={textareaRef}
              value={val}
              onChange={e => setVal(e.target.value)}
              rows={3}
              onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } if (e.key === 'Enter' && e.ctrlKey) submit(); }}
              className="w-full text-sm px-2 py-1.5 rounded-lg border border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 bg-white dark:bg-gray-700 text-gray-900 dark:text-white resize-none"
            />
            <div className="flex items-center gap-2 mt-1.5">
              <button onClick={submit} className="px-2.5 py-1 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium transition-colors">Save</button>
              <button onClick={cancel} className="px-2.5 py-1 text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 font-medium transition-colors">Cancel</button>
              <span className="text-[10px] text-gray-500 dark:text-gray-400 ml-auto">Ctrl+Enter to save</span>
            </div>
          </>
        ) : (
          <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap leading-relaxed">{note.text}</p>
        )}
      </div>
    </div>
  );
}

export function TaskDetail({ taskId, onClose, toast }) {
  const { state, dispatch, getBucketsForPlan, getPriorities, stageTaskDraft, commitTaskDraft, draftEpoch, saveFailed, getWorkspaceSnapshot } = usePlanner();
  const { tasks, members, labels: labelMap, plans } = state;
  const task = taskId ? tasks[taskId] : null;
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Deleting a label here removes it from EVERY task, not just this one, so it
  // gets the same confirmation + usage count as the Labels panel.
  const [deleteLabelId, setDeleteLabelId] = useState(null);
  const [newCheckText, setNewCheckText] = useState('');
  const [newNote, setNewNote] = useState('');
  const [noteAuthor, setNoteAuthor] = useState('You');
  const [addingLabel, setAddingLabel] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState(LABEL_COLORS[0]);
  const trapRef = useFocusTrap(!!task);

  // Input events synchronously stage text in the provider's persistence overlay.
  // Local rendering stays cheap; blur/close commits one undoable edit. A fresh
  // ownership epoch resets cached local text before another tab's data is used.
  const [titleDraft, setTitleDraft] = useState(task?.title ?? '');
  const [descDraft, setDescDraft] = useState(task?.description ?? '');
  useEffect(() => {
    setTitleDraft(task?.title ?? '');
    setDescDraft(task?.description ?? '');
  }, [taskId, task?.title, task?.description, draftEpoch]);
  useEffect(() => () => commitTaskDraft(taskId), [taskId, commitTaskDraft]);

  const update = (fields) => dispatch({ type: 'UPDATE_TASK', payload: { id: taskId, ...fields } });

  const commitDrafts = () => commitTaskDraft(taskId);

  // Every close path commits pending drafts first (unmount doesn't fire blur).
  const handleClose = () => { commitDrafts(); onClose(); };

  // Stack-aware: Escape closes the drawer only when it's the topmost overlay
  // (not when a ConfirmDialog sits above it, and inline edits stopPropagation).
  useEscapeClose(!!task, handleClose);

  if (!task) return null;

  const plan = plans[task.planId];
  const buckets = getBucketsForPlan(task.planId);
  const taskLabels = (task.labelIds || []).map(id => labelMap[id]).filter(Boolean);
  const allLabels = Object.values(labelMap);

  const duplicateTask = () => {
    const id = generateId();
    const bucketCount = Object.values(tasks).filter(t => t.bucketId === task.bucketId).length;
    dispatch({
      type: 'CREATE_TASK',
      payload: {
        ...task,
        id,
        title: `${task.title} (copy)`,
        recurrenceProcessed: false,
        labelIds: [...(task.labelIds || [])],
        checklist: (task.checklist || []).map(c => ({ ...c, id: generateId() })),
        notesList: task.notesList ? task.notesList.map(n => ({ ...n })) : task.notesList,
        order: bucketCount,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });
    toast('Task duplicated', 'success');
  };

  const addChecklist = () => {
    if (!newCheckText.trim()) return;
    update({ checklist: [...(task.checklist || []), { id: generateId(), text: newCheckText.trim(), completed: false }] });
    setNewCheckText('');
  };

  const updateCheck = (idx, fields) => {
    const updated = (task.checklist || []).map((c, i) => i === idx ? { ...c, ...fields } : c);
    update({ checklist: updated });
  };

  const deleteCheck = (idx) => {
    update({ checklist: (task.checklist || []).filter((_, i) => i !== idx) });
  };

  // Migrate legacy string notes → array on first access
  const notesList = task.notesList || (
    task.notes
      ? [{ id: 'legacy-0', text: task.notes, authorName: 'System', createdAt: task.createdAt, updatedAt: null, edited: false }]
      : []
  );

  const addNote = () => {
    if (!newNote.trim()) return;
    const entry = {
      id: generateId(),
      text: newNote.trim(),
      authorName: noteAuthor || 'You',
      createdAt: new Date().toISOString(),
      updatedAt: null,
      edited: false,
    };
    update({ notesList: [...notesList, entry], notes: '' }); // clear legacy string
    setNewNote('');
    toast('Note added', 'success');
  };

  const editNote = (noteId, newText) => {
    update({
      notesList: notesList.map(n =>
        n.id === noteId ? { ...n, text: newText, updatedAt: new Date().toISOString(), edited: true } : n
      ),
    });
  };

  const deleteNote = (noteId) => {
    update({ notesList: notesList.filter(n => n.id !== noteId) });
    toast('Note deleted', 'info');
  };

  const handleAddLabel = () => {
    if (!newLabelName.trim()) return;
    const id = generateId();
    dispatch({ type: 'CREATE_LABEL', payload: { id, name: newLabelName.trim(), color: newLabelColor } });
    update({ labelIds: [...(task.labelIds || []), id] });
    setNewLabelName(''); setAddingLabel(false);
    toast('Label created', 'success');
  };

  const toggleLabel = (labelId) => {
    const ids = task.labelIds || [];
    update({ labelIds: ids.includes(labelId) ? ids.filter(x => x !== labelId) : [...ids, labelId] });
  };

  const { done: checkDone, total: checkTotal } = checklistProgress(task);

  return (
    <>
      {/* Backdrop */}
      <div aria-hidden="true" className="fixed inset-0 z-40 bg-black/20 dark:bg-black/40" onClick={handleClose} />

      {/* Panel */}
      <div ref={trapRef} role="dialog" aria-modal="true" aria-label={`Task: ${task.title}`} tabIndex={-1}
        className="fixed right-0 top-0 h-full w-full max-w-xl z-50 bg-white dark:bg-gray-900 shadow-2xl flex flex-col animate-slide-in focus:outline-none">
        {saveFailed && (
          <div role="alert" className="flex-shrink-0 bg-red-700 text-white text-sm px-4 py-3">
            <p>Changes aren&apos;t being saved. Export a backup including the text currently in this editor before leaving.</p>
            <button onClick={() => downloadBackup(getWorkspaceSnapshot(), SCHEMA_VERSION)} className="underline font-semibold mt-1">Export current workspace</button>
          </div>
        )}
        {/* Header */}
        <div className="flex items-start gap-3 px-6 py-4 border-b border-gray-100 dark:border-gray-800 flex-shrink-0">
          <button
            onClick={() => {
              if (task.completed) { update({ completed: false }); return; }
              // Recurrence-aware complete (handles non-recurring tasks too).
              const nextId = generateId();
              const generates = !!nextOccurrence(task);
              if (generates && Object.hasOwn(tasks, nextId)) {
                toast('Could not create the next occurrence. Please try again.', 'error');
                return;
              }
              dispatch({ type: 'COMPLETE_RECURRING_TASK', payload: { id: task.id, nextId } });
              if (task.recurrence) toast(generates ? 'Recurring task completed — next occurrence created' : 'Task completed', 'success');
            }}
            className="mt-1 flex-shrink-0 text-gray-500 dark:text-gray-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
            aria-label={task.completed ? 'Mark task incomplete' : 'Mark task complete'}
          >
            {task.completed ? <CheckCircle2 size={20} className="text-green-600 dark:text-green-400" /> : <Circle size={20} />}
          </button>
          <div className="flex-1 min-w-0">
            <input
              value={titleDraft}
              onChange={e => { if (stageTaskDraft(taskId, 'title', e.target.value)) setTitleDraft(e.target.value); }}
              onBlur={commitDrafts}
              onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              className={`w-full text-base font-semibold bg-transparent border-none outline-none text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 ${task.completed ? 'line-through text-gray-500 dark:text-gray-400' : ''}`}
              placeholder="Task title"
              aria-label="Task title"
            />
            {plan && (
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                in <span className="font-medium text-gray-700 dark:text-gray-200 inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: safeColor(plan.color) }} />
                  {plan.name}
                </span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button onClick={duplicateTask} className="p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 text-gray-500 dark:text-gray-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors" title="Duplicate task" aria-label="Duplicate task">
              <Copy size={16} />
            </button>
            <button onClick={() => { commitDrafts(); dispatch({ type: 'ARCHIVE_TASK', payload: task.id }); toast('Task archived', 'info'); onClose(); }} className="p-1.5 rounded-lg hover:bg-amber-50 dark:hover:bg-amber-900/20 text-gray-500 dark:text-gray-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors" title="Archive task" aria-label="Archive task">
              <Archive size={16} />
            </button>
            <button onClick={() => setDeleteOpen(true)} className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-500 dark:text-gray-500 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-300 dark:hover:text-red-400 transition-colors" title="Delete task" aria-label="Delete task">
              <Trash2 size={16} />
            </button>
            <button onClick={handleClose} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors" aria-label="Close task details">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto scrollbar-thin">
          <div className="px-6 py-5 space-y-6">

            {/* Description */}
            <div>
              <div className="flex items-center gap-2 mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                <AlignLeft size={13} /> Description
              </div>
              <textarea
                value={descDraft}
                onChange={e => { if (stageTaskDraft(taskId, 'description', e.target.value)) setDescDraft(e.target.value); }}
                onBlur={commitDrafts}
                rows={3} placeholder="Add a description…"
                aria-label="Description"
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none transition-all"
              />
            </div>

            {/* Properties grid */}
            <div className="grid grid-cols-2 gap-4">
              {/* Bucket */}
              <div>
                <p className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Bucket</p>
                <CustomSelect
                  label="Bucket"
                  value={task.bucketId}
                  onChange={v => update({ bucketId: v })}
                  options={buckets.map(b => ({ value: b.id, label: b.name }))}
                />
              </div>

              {/* Priority */}
              <div>
                <p className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Priority</p>
                <CustomSelect
                  label="Priority"
                  value={task.priority}
                  onChange={v => update({ priority: v })}
                  options={getPriorities().map(p => ({ value: p.id, label: p.name }))}
                />
              </div>

              {/* Start Date */}
              <div>
                <p className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Start Date</p>
                <DatePicker
                  value={task.startDate}
                  onChange={v => update({ startDate: v })}
                  placeholder="Start date"
                />
              </div>

              {/* Due Date */}
              <div>
                <p className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Due Date</p>
                <DatePicker
                  value={task.dueDate}
                  onChange={v => update({ dueDate: v })}
                  placeholder="Due date"
                />
              </div>
            </div>

            {/* Recurrence */}
            <div>
              <p className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Repeat</p>
              <CustomSelect
                label="Repeat"
                value={task.recurrence || 'none'}
                onChange={v => update({ recurrence: v === 'none' ? null : v })}
                options={[
                  { value: 'none', label: 'Does not repeat' },
                  { value: 'daily', label: 'Daily' },
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'monthly', label: 'Monthly' },
                ]}
              />
              {task.recurrence && (
                <div className="mt-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gray-500 dark:text-gray-400 w-10 flex-shrink-0">Ends</span>
                    <CustomSelect
                      label="Repeat ends"
                      className="flex-1"
                      value={task.recurrenceEnd?.type || 'never'}
                      onChange={(v) => {
                        if (v === 'never') update({ recurrenceEnd: null });
                        else if (v === 'after') update({ recurrenceEnd: { type: 'after', remaining: task.recurrenceEnd?.type === 'after' ? task.recurrenceEnd.remaining : 5 } });
                        else update({ recurrenceEnd: { type: 'on', date: task.recurrenceEnd?.type === 'on' ? task.recurrenceEnd.date : (task.dueDate || null) } });
                      }}
                      options={[
                        { value: 'never', label: 'Never' },
                        { value: 'after', label: 'After N occurrences' },
                        { value: 'on', label: 'On date' },
                      ]}
                    />
                  </div>
                  {task.recurrenceEnd?.type === 'after' && (
                    <div className="flex items-center gap-2 pl-12">
                      <input
                        type="number" min="1" value={task.recurrenceEnd.remaining}
                        onChange={e => update({ recurrenceEnd: { type: 'after', remaining: Math.max(1, parseInt(e.target.value, 10) || 1) } })}
                        aria-label="Number of occurrences"
                        className="w-20 px-2 py-1.5 text-sm rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">occurrence(s) total (incl. this one)</span>
                    </div>
                  )}
                  {task.recurrenceEnd?.type === 'on' && (
                    <div className="pl-12">
                      <DatePicker value={task.recurrenceEnd.date} onChange={v => update({ recurrenceEnd: { type: 'on', date: v } })} placeholder="End date" />
                    </div>
                  )}
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    {task.recurrenceProcessed
                      ? 'This occurrence has already processed its repeat rule. Reopening or editing it will not create another occurrence. Duplicate it to start a fresh occurrence.'
                      : 'Completing this task creates the next occurrence when its repeat rule allows. Edits apply to this occurrence only.'}
                  </p>
                </div>
              )}
            </div>

            {/* Meeting */}
            <MeetingSection task={task} members={state.members} update={update} />

            {/* Assignees */}
            <div>
              <p className="block text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-1.5">Assignees</p>
              <MemberPicker
                members={members}
                selectedIds={task.assigneeIds || []}
                onChange={(assigneeIds) => update({ assigneeIds })}
                noun="assignees"
              />
            </div>

            {/* Labels */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Labels</p>
                <button onClick={() => setAddingLabel(a => !a)} className="text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium flex items-center gap-1">
                  <Plus size={11} /> New label
                </button>
              </div>

              {/* Applied labels */}
              <div className="flex flex-wrap gap-1.5 mb-2">
                {taskLabels.map(label => (
                  <LabelChip key={label.id} label={label} onRemove={() => toggleLabel(label.id)} />
                ))}
                {taskLabels.length === 0 && <span className="text-xs text-gray-500 dark:text-gray-400">No labels applied</span>}
              </div>

              {/* Available labels (not on this task) — with add + delete */}
              {allLabels.filter(l => !(task.labelIds || []).includes(l.id)).length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {allLabels.filter(l => !(task.labelIds || []).includes(l.id)).map(label => (
                    <span key={label.id} className="group/lbl inline-flex items-center gap-0.5">
                      <button
                        onClick={() => toggleLabel(label.id)}
                        className="px-2 py-0.5 rounded-full text-xs font-medium border border-dashed text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                        style={{ borderColor: safeColor(label.color) }}
                      >
                        + {label.name}
                      </button>
                      <button
                        onClick={() => setDeleteLabelId(label.id)}
                        aria-label={`Delete label "${label.name}" from all tasks`}
                        className="opacity-100 sm:opacity-0 sm:group-hover/lbl:opacity-100 sm:focus-visible:opacity-100 -ml-0.5 w-4 h-4 flex items-center justify-center rounded-full hover:bg-red-100 dark:hover:bg-red-900/30 text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-all"
                        title="Delete label everywhere"
                      >
                        <X size={9} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Create new label form */}
              {addingLabel && (
                <div className="flex items-center gap-2 p-2 bg-gray-50 dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700">
                  <input
                    value={newLabelName} onChange={e => setNewLabelName(e.target.value)}
                    placeholder="Label name"
                    onKeyDown={e => { if (e.key === 'Enter') handleAddLabel(); if (e.key === 'Escape') { e.stopPropagation(); setAddingLabel(false); } }}
                    className="flex-1 text-sm px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                    autoFocus
                  />
                  {/* Named, keyboard-operable swatches. Selection is carried by
                      aria-pressed and a visible check — never by colour alone,
                      which is invisible to anyone who can't distinguish them. */}
                  <ColorSwatchGroup
                    colors={LABEL_COLORS.slice(0, 6)}
                    value={newLabelColor}
                    onChange={setNewLabelColor}
                    label="Label colour"
                    size="sm"
                    className="flex-nowrap"
                  />
                  <button onClick={handleAddLabel} className="px-2.5 py-1 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium">Add</button>
                </div>
              )}
            </div>

            {/* Checklist */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Checklist {checkTotal > 0 && <span className="font-normal normal-case ml-1 text-gray-500 dark:text-gray-400">({checkDone}/{checkTotal})</span>}
                </p>
              </div>
              {checkTotal > 0 && (
                <div className="mb-3 h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${(checkDone / checkTotal) * 100}%` }} />
                </div>
              )}
              <div className="space-y-0.5">
                {(task.checklist || []).map((item, idx) => (
                  <ChecklistItem key={item.id} item={item}
                    onToggle={(v) => updateCheck(idx, { completed: v })}
                    onDelete={() => deleteCheck(idx)}
                    onEdit={(t) => updateCheck(idx, { text: t })}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2 mt-2">
                <input value={newCheckText} onChange={e => setNewCheckText(e.target.value)} placeholder="Add checklist item…"
                  onKeyDown={e => { if (e.key === 'Enter') addChecklist(); if (e.key === 'Escape') { e.stopPropagation(); setNewCheckText(''); } }}
                  className="flex-1 text-sm px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                <button onClick={addChecklist} aria-label="Add checklist item" className="p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"><Plus size={14} /></button>
              </div>
            </div>

            {/* Notes */}
            <div>
              <div className="flex items-center gap-2 mb-3 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                <MessageSquare size={13} /> Notes
                {notesList.length > 0 && <span className="font-normal normal-case text-gray-500 dark:text-gray-400">({notesList.length})</span>}
              </div>

              {/* Note list */}
              {notesList.length > 0 && (
                <div className="space-y-2 mb-3">
                  {notesList.map(note => (
                    <NoteEntry key={note.id} note={note} onEdit={editNote} onDelete={deleteNote} />
                  ))}
                </div>
              )}

              {/* Add note */}
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 overflow-hidden focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
                <textarea
                  value={newNote} onChange={e => setNewNote(e.target.value)} rows={2}
                  placeholder="Add a note… (Ctrl+Enter to submit)"
                  onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) addNote(); }}
                  className="w-full px-3 py-2.5 text-sm bg-transparent text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400 focus:outline-none resize-none"
                />
                <div className="flex items-center gap-2 px-3 py-2 border-t border-gray-100 dark:border-gray-700">
                  {/* Author picker from members */}
                  <select
                    aria-label="Note author"
                    value={noteAuthor}
                    onChange={e => setNoteAuthor(e.target.value)}
                    className="text-xs text-gray-500 dark:text-gray-400 bg-transparent border-none outline-none cursor-pointer appearance-none pr-1 font-medium"
                  >
                    <option value="You">You</option>
                    {Object.values(members).map(m => (
                      <option key={m.id} value={m.name.split(' ')[0]}>{m.name.split(' ')[0]}</option>
                    ))}
                  </select>
                  <span aria-hidden="true" className="w-px h-4 bg-gray-200 dark:bg-gray-700" />
                  <button
                    onClick={addNote}
                    disabled={!newNote.trim()}
                    className="ml-auto px-3 py-1 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed font-medium transition-colors"
                  >
                    Add Note
                  </button>
                </div>
              </div>
            </div>

            {/* Metadata */}
            <div className="pt-4 border-t border-gray-100 dark:border-gray-800 text-xs text-gray-500 dark:text-gray-400 space-y-1">
              <p>Created: {formatDateFull(task.createdAt)}</p>
              <p>Last modified: {formatDateFull(task.updatedAt)}</p>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen} onClose={() => setDeleteOpen(false)}
        onConfirm={() => { dispatch({ type: 'DELETE_TASK', payload: task.id }); toast('Task deleted', 'info'); onClose(); }}
        title="Delete task?" message={`"${task.title}" will be permanently deleted.`}
      />

      {/* Mirrors the Labels panel: names the blast radius before a global delete. */}
      <ConfirmDialog
        open={!!deleteLabelId} onClose={() => setDeleteLabelId(null)}
        onConfirm={() => {
          dispatch({ type: 'DELETE_LABEL', payload: deleteLabelId });
          toast('Label deleted', 'info');
          setDeleteLabelId(null);
        }}
        title="Delete label?"
        message={deleteLabelId
          ? `Delete "${labelMap[deleteLabelId]?.name ?? ''}" everywhere? It will be removed from ${Object.values(tasks).filter(t => (t.labelIds || []).includes(deleteLabelId)).length} task(s).`
          : ''}
      />
    </>
  );
}
