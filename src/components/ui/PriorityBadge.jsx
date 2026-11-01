import { hexToRgba, safeColor } from '../../utils/colors';

// Renders a priority chip from a priority record { name, color }.
// Colors are inline (hex) so custom priorities work. Renders nothing if the
// priority is missing (e.g. a dangling reference).
export function PriorityBadge({ priority, showDot = true, className = '' }) {
  if (!priority) return null;
  return (
    <span
      // The accent is carried by the dot and the tint, NOT by the text: the
      // raw accent over its own 13% tint fails AA for most palette colours.
      // Neutral text is readable on the tint in both themes.
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold text-gray-800 dark:text-gray-100 ${className}`}
      style={{ backgroundColor: hexToRgba(safeColor(priority.color), 0.13) }}
    >
      {showDot && <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: safeColor(priority.color) }} />}
      {priority.name}
    </span>
  );
}
