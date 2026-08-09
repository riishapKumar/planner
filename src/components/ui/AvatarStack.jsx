import { Avatar } from './Avatar';

// Overlapping avatars with a +N overflow bubble, so a task with eight people on
// it still occupies the same card width as one with a single assignee.
export function AvatarStack({ members = [], size = 'xs', max = 3 }) {
  if (members.length === 0) return null;
  const shown = members.slice(0, max);
  const overflow = members.length - shown.length;
  const bubble = size === 'xs' ? 'w-5 h-5 text-[9px]' : 'w-6 h-6 text-[10px]';

  return (
    <div className="flex items-center -space-x-1.5" title={members.map(m => m.name).join(', ')}>
      {shown.map(m => (
        <Avatar key={m.id} name={m.name} color={m.color} size={size} className="ring-2 ring-white dark:ring-gray-800" />
      ))}
      {overflow > 0 && (
        <div className={`${bubble} rounded-full flex items-center justify-center font-semibold flex-shrink-0 select-none ring-2 ring-white dark:ring-gray-800 bg-gray-200 dark:bg-gray-600 text-gray-600 dark:text-gray-200`}>
          +{overflow}
        </div>
      )}
    </div>
  );
}
