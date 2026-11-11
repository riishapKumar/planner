import { Modal } from './Modal';

const SHORTCUTS = [
  { keys: ['N'], desc: 'New task in the first bucket' },
  { keys: ['B'], desc: 'New bucket' },
  { keys: ['Ctrl', 'Z'], desc: 'Undo' },
  { keys: ['Ctrl', 'Shift', 'Z'], desc: 'Redo' },
  { keys: ['Ctrl', 'K'], desc: 'Command palette' },
  { keys: ['Ctrl', '/'], desc: 'Focus search' },
  { keys: ['Esc'], desc: 'Close panel or dialog' },
  { keys: ['?'], desc: 'Show this help' },
];

export function ShortcutsHelp({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <div className="p-6 space-y-1">
        {SHORTCUTS.map((s, i) => (
          <div key={i} className="flex items-center justify-between gap-4 py-1.5">
            <span className="text-sm text-gray-600 dark:text-gray-300">{s.desc}</span>
            <span className="flex items-center gap-1">
              {s.keys.map((k, j) => (
                <kbd key={j} className="px-2 py-0.5 text-xs font-semibold rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-600 dark:text-gray-300 shadow-sm">{k}</kbd>
              ))}
            </span>
          </div>
        ))}
        <p className="text-[11px] text-gray-500 dark:text-gray-400 pt-3">Workspace shortcuts apply outside open panels, pickers, menus and dialogs, and are ignored while typing in a field. Escape closes the topmost surface. On Mac, use ⌘ instead of Ctrl.</p>
      </div>
    </Modal>
  );
}
