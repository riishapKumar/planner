import { hexToRgba } from '../../utils/colors';

// Renders a priority chip from a priority record { name, color }.
// Colors are inline (hex) so custom priorities work. Renders nothing if the
// priority is missing (e.g. a dangling reference).
export function PriorityBadge({ priority, showDot = true, className = '' }) {
  if (!priority) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${className}`}
      style={{ backgroundColor: hexToRgba(priority.color, 0.13), color: priority.color }}
    >
      {showDot && <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: priority.color }} />}
      {priority.name}
    </span>
  );
}
