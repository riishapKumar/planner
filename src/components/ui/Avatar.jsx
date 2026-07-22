import { getInitials } from '../../utils/helpers';

export function Avatar({ name, color, size = 'md', className = '', title: titleProp }) {
  const sizes = { xs: 'w-5 h-5 text-[9px]', sm: 'w-6 h-6 text-[10px]', md: 'w-8 h-8 text-xs', lg: 'w-10 h-10 text-sm' };
  return (
    <div
      className={`${sizes[size]} rounded-full flex items-center justify-center font-semibold text-white flex-shrink-0 select-none ${className}`}
      style={{ backgroundColor: color || '#6366f1' }}
      title={titleProp || name}
    >
      {getInitials(name)}
    </div>
  );
}
