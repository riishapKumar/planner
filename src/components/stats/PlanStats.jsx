import { useMemo } from 'react';
import { usePlanner } from '../../context/PlannerContext';
import { Modal } from '../ui/Modal';

function Bar({ label, value, max, color, count }) {
  const pct = max ? (value / max) * 100 : 0;
  return (
    <div className="flex items-center gap-3">
      <div className="w-24 text-xs text-gray-600 dark:text-gray-400 text-right truncate flex-shrink-0">{label}</div>
      <div className="flex-1 h-5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
      <div className="w-8 text-xs text-gray-600 dark:text-gray-400 text-right flex-shrink-0">{count}</div>
    </div>
  );
}

function DonutRing({ pct, color = '#6366f1', size = 80 }) {
  const r = 30, cx = 40, cy = 40;
  const circ = 2 * Math.PI * r;
  const dash = (pct / 100) * circ;
  return (
    <svg width={size} height={size} viewBox="0 0 80 80">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="currentColor" strokeWidth="10" className="text-gray-100 dark:text-gray-800" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={color} strokeWidth="10"
        strokeDasharray={`${dash} ${circ}`} strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cy})`} />
      <text x={cx} y={cy - 4} textAnchor="middle" fontSize="14" fontWeight="700" fill={color}>{pct}%</text>
      <text x={cx} y={cy + 10} textAnchor="middle" fontSize="9" fill="#9ca3af">done</text>
    </svg>
  );
}

export function PlanStats({ open, onClose }) {
  const { state, getTasksForPlan, getBucketsForPlan, getPriorities, getPlanStats } = usePlanner();
  const { currentPlanId, plans } = state;
  const plan = currentPlanId ? plans[currentPlanId] : null;

  const tasks = useMemo(() => getTasksForPlan(currentPlanId || ''), [currentPlanId, getTasksForPlan]);
  const buckets = useMemo(() => getBucketsForPlan(currentPlanId || ''), [currentPlanId, getBucketsForPlan]);

  // Single source of truth — same numbers as the sidebar/TopNav badges.
  const { total, completed, inProgress, overdue, pct, checklistTotal, checklistDone, checklistPct } =
    getPlanStats(currentPlanId || '');

  const byBucket = buckets.map(b => {
    const count = tasks.filter(t => t.bucketId === b.id).length;
    return { label: b.name, count, color: b.color };
  });

  const byPriority = getPriorities().map(p => ({
    label: p.name, count: tasks.filter(t => t.priority === p.id).length, color: p.color,
  }));

  const maxBucket = Math.max(...byBucket.map(x => x.count), 1);
  const maxPriority = Math.max(...byPriority.map(x => x.count), 1);

  return (
    <Modal open={open} onClose={onClose} title={`Stats — ${plan?.name || ''}`} size="md">
      <div className="p-6 space-y-6">
        {/* Summary cards */}
        <div className="flex items-center justify-between">
          <div className="grid grid-cols-4 gap-3 flex-1">
            {[
              { label: 'Total', value: total, color: 'text-gray-700 dark:text-gray-300', bg: 'bg-gray-50 dark:bg-gray-800' },
              { label: 'Completed', value: completed, color: 'text-green-700 dark:text-green-400', bg: 'bg-green-50 dark:bg-green-900/20' },
              { label: 'In Progress', value: inProgress, color: 'text-blue-700 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-900/20' },
              { label: 'Overdue', value: overdue, color: 'text-red-700 dark:text-red-400', bg: 'bg-red-50 dark:bg-red-900/20' },
            ].map(s => (
              <div key={s.label} className={`${s.bg} rounded-xl p-3 text-center`}>
                <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
                <p className="text-xs text-gray-600 dark:text-gray-300 mt-0.5">{s.label}</p>
              </div>
            ))}
          </div>
          <div className="ml-6">
            <DonutRing pct={pct} color={plan?.color || '#6366f1'} size={90} />
          </div>
        </div>

        {/* Checklist (subtask) progress */}
        {checklistTotal > 0 && (
          <div className="bg-gray-50 dark:bg-gray-800 rounded-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">Subtasks</h3>
              <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">{checklistDone}/{checklistTotal} done · {checklistPct}%</span>
            </div>
            <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div className="h-full bg-green-500 rounded-full transition-all" style={{ width: `${checklistPct}%` }} />
            </div>
          </div>
        )}

        {/* By Bucket */}
        <div>
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Tasks by Bucket</h3>
          <div className="space-y-2">
            {byBucket.map(b => (
              <Bar key={b.label} label={b.label} value={b.count} max={maxBucket} color={b.color} count={b.count} />
            ))}
            {byBucket.length === 0 && <p className="text-sm text-gray-500 dark:text-gray-400">No buckets yet</p>}
          </div>
        </div>

        {/* By Priority */}
        <div>
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Tasks by Priority</h3>
          <div className="space-y-2">
            {byPriority.map(b => (
              <Bar key={b.label} label={b.label} value={b.count} max={maxPriority} color={b.color} count={b.count} />
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
