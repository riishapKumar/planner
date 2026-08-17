import { CheckCircle, AlertCircle, Info, X } from 'lucide-react';

const ICONS = {
  success: <CheckCircle size={16} className="text-green-500" />,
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
      <button onClick={() => onRemove(toast.id)} aria-label="Dismiss notification" className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
        <X size={14} />
      </button>
    </div>
  );
}

export function ToastContainer({ toasts, onRemove }) {
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id} className="pointer-events-auto">
          <Toast toast={t} onRemove={onRemove} />
        </div>
      ))}
    </div>
  );
}
