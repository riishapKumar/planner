import { CheckCircle, AlertCircle, Info, X } from 'lucide-react';

const ICONS = {
  success: <CheckCircle size={16} className="text-green-600 dark:text-green-400" />,
  error:   <AlertCircle size={16} className="text-red-500" />,
  info:    <Info size={16} className="text-blue-500" />,
};

const BG = {
  success: 'bg-white dark:bg-gray-800 border-l-4 border-green-500',
  error:   'bg-white dark:bg-gray-800 border-l-4 border-red-500',
  info:    'bg-white dark:bg-gray-800 border-l-4 border-blue-500',
};

export function Toast({ toast, onRemove }) {
  return (
    <div className={`flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg min-w-64 max-w-sm animate-toast-in ${BG[toast.type] || BG.info}`}>
      {ICONS[toast.type]}
      <span className="flex-1 text-sm text-gray-800 dark:text-gray-200">{toast.message}</span>
      <button onClick={() => onRemove(toast.id)} aria-label="Dismiss notification" className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
        <X size={14} />
      </button>
    </div>
  );
}

// Two separate live regions, because the urgency differs and mixing them means
// a routine "Task created" can interrupt — or be interrupted by — a real
// failure. Errors are assertive (role="alert"); everything else is polite
// (role="status"), which waits for a pause in speech.
//
// Only ADDED nodes are announced, so an existing toast is never re-read when a
// different one appears or is dismissed. That falls out of keeping each toast
// as its own child and never re-keying the list.
export function ToastContainer({ toasts, onRemove }) {
  const polite = toasts.filter(t => t.type !== 'error');
  const assertive = toasts.filter(t => t.type === 'error');

  const list = (items) => items.map(t => (
    <div key={t.id} className="pointer-events-auto">
      <Toast toast={t} onRemove={onRemove} />
    </div>
  ));

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {/* Bare aria-live rather than role="status"/"alert": the regions are
          always mounted (a live region has to exist before content lands in it
          to be announced reliably), and an always-present role="alert" would
          compete with the genuine one-off alerts elsewhere in the app, such as
          the save-failure banner. */}
      {/* No aria-label: a name on a role-less div is prohibited ARIA (axe flags
          it), and a live region is not a landmark — it needs no name, only the
          politeness setting. */}
      <div data-live="polite" aria-live="polite" aria-atomic="false" className="flex flex-col gap-2">
        {list(polite)}
      </div>
      <div data-live="assertive" aria-live="assertive" aria-atomic="false" className="flex flex-col gap-2">
        {list(assertive)}
      </div>
    </div>
  );
}
