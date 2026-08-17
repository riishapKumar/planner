import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useEscapeClose } from '../../hooks/useEscapeClose';

export function ConfirmDialog({
  open, onClose, onCancel, onConfirm,
  title = 'Are you sure?', message,
  confirmLabel = 'Delete', cancelLabel = 'Cancel',
  danger = true, destructive,
}) {
  const isDanger = destructive !== undefined ? destructive : danger;
  const cancelRef = useRef(null);
  const trapRef = useFocusTrap(open);
  const handleCancel = onCancel ?? onClose;
  useEscapeClose(open, handleCancel);

  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden="true" className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={handleCancel} />
      <div ref={trapRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        className="relative w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 animate-fade-in focus:outline-none">
        <div className="p-6">
          <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-4 ${isDanger ? 'bg-red-100 dark:bg-red-900/30' : 'bg-blue-100 dark:bg-blue-900/30'}`}>
            <AlertTriangle size={22} className={isDanger ? 'text-red-600 dark:text-red-400' : 'text-blue-600 dark:text-blue-400'} />
          </div>
          <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1">{title}</h3>
          {message && <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">{message}</p>}
          <div className="flex gap-3 justify-end">
            <button
              ref={cancelRef}
              onClick={handleCancel}
              className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg transition-colors"
            >
              {cancelLabel}
            </button>
            <button
              onClick={() => { onConfirm(); onClose?.(); }}
              className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors ${isDanger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
