export const PRIORITY_CONFIG = {
  urgent:    { label: 'Urgent',    bg: 'bg-red-100',    text: 'text-red-700',    border: 'border-red-200',    dot: 'bg-red-500',    bar: '#ef4444' },
  important: { label: 'Important', bg: 'bg-orange-100', text: 'text-orange-700', border: 'border-orange-200', dot: 'bg-orange-500', bar: '#f97316' },
  medium:    { label: 'Medium',    bg: 'bg-blue-100',   text: 'text-blue-700',   border: 'border-blue-200',   dot: 'bg-blue-500',   bar: '#3b82f6' },
  low:       { label: 'Low',       bg: 'bg-gray-100',   text: 'text-gray-600',   border: 'border-gray-200',   dot: 'bg-gray-400',   bar: '#9ca3af' },
};

// Default priority set, used to seed new workspaces and to migrate v1 data.
// Keyed by stable ids that match the legacy priority keys so existing tasks
// (which store `priority: 'medium'` etc.) keep working without migration.
export function defaultPriorities() {
  return {
    urgent:    { id: 'urgent',    name: 'Urgent',    color: PRIORITY_CONFIG.urgent.bar,    order: 0 },
    important: { id: 'important', name: 'Important', color: PRIORITY_CONFIG.important.bar, order: 1 },
    medium:    { id: 'medium',    name: 'Medium',    color: PRIORITY_CONFIG.medium.bar,    order: 2 },
    low:       { id: 'low',       name: 'Low',       color: PRIORITY_CONFIG.low.bar,        order: 3 },
  };
}

export const MEMBER_COLORS = [
  '#6366f1', '#8b5cf6', '#ec4899', '#f43f5e',
  '#f97316', '#eab308', '#22c55e', '#14b8a6',
  '#3b82f6', '#06b6d4', '#84cc16', '#a855f7',
];

export const PLAN_COLORS = [
  { name: 'Blue',   value: '#3b82f6' },
  { name: 'Purple', value: '#8b5cf6' },
  { name: 'Pink',   value: '#ec4899' },
  { name: 'Red',    value: '#ef4444' },
  { name: 'Orange', value: '#f97316' },
  { name: 'Green',  value: '#22c55e' },
  { name: 'Teal',   value: '#14b8a6' },
  { name: 'Indigo', value: '#6366f1' },
];

export const BUCKET_COLORS = [
  '#6366f1', '#8b5cf6', '#3b82f6', '#06b6d4',
  '#22c55e', '#eab308', '#f97316', '#ef4444',
  '#ec4899', '#14b8a6', '#84cc16', '#a855f7',
];

export const LABEL_COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e',
  '#14b8a6', '#3b82f6', '#6366f1', '#8b5cf6',
  '#ec4899', '#64748b', '#0ea5e9', '#84cc16',
];

export function getMemberColor(index) {
  return MEMBER_COLORS[index % MEMBER_COLORS.length];
}

export function hexToRgba(hex, alpha = 1) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
