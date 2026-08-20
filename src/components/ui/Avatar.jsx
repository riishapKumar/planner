import { getInitials } from '../../utils/helpers';
import { safeColor, foregroundFor } from '../../utils/colors';

export function Avatar({ name, color, size = 'md', className = '', title: titleProp }) {
  const sizes = { xs: 'w-5 h-5 text-[9px]', sm: 'w-6 h-6 text-[10px]', md: 'w-8 h-8 text-xs', lg: 'w-10 h-10 text-sm' };
  // Initials sit directly on a user-chosen colour, so the foreground is derived
  // rather than assumed white — 15 of the 16 palette colours fail AA on white.
  const bg = safeColor(color, '#6366f1');
  return (
    <div
      className={`${sizes[size]} rounded-full flex items-center justify-center font-semibold flex-shrink-0 select-none ${className}`}
      style={{ backgroundColor: bg, color: foregroundFor(bg) }}
      title={titleProp || name}
    >
      {getInitials(name)}
    </div>
  );
}
