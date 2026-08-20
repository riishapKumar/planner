// Default priority set, used to seed new workspaces and to migrate v1 data.
// Keyed by stable ids that match the legacy priority keys so existing tasks
// (which store `priority: 'medium'` etc.) keep working without migration.
//
// Colours are plain hex on purpose: priorities are user-customizable and every
// surface renders from `priority.color` via PriorityBadge. The old config also
// carried Tailwind class names (bg-red-100, text-red-700, …) which nothing has
// read since priorities moved into state — they're gone so they can't be
// picked back up by mistake.
export function defaultPriorities() {
  return {
    urgent:    { id: 'urgent',    name: 'Urgent',    color: '#ef4444', order: 0 },
    important: { id: 'important', name: 'Important', color: '#f97316', order: 1 },
    medium:    { id: 'medium',    name: 'Medium',    color: '#3b82f6', order: 2 },
    low:       { id: 'low',       name: 'Low',       color: '#9ca3af', order: 3 },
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

// Swatches need a name a person can actually hear. "#ef4444" is not a colour to
// anyone using a screen reader, and it isn't much of one to anyone else either.
// Covers every colour in every palette — label, member, bucket, plan and
// priority — so no picker anywhere can fall back to announcing a hex code.
const COLOR_NAMES = {
  '#ef4444': 'Red', '#f97316': 'Orange', '#eab308': 'Yellow', '#22c55e': 'Green',
  '#14b8a6': 'Teal', '#3b82f6': 'Blue', '#6366f1': 'Indigo', '#8b5cf6': 'Violet',
  '#ec4899': 'Pink', '#64748b': 'Slate', '#0ea5e9': 'Sky', '#84cc16': 'Lime',
  '#f43f5e': 'Rose', '#06b6d4': 'Cyan', '#a855f7': 'Purple', '#9ca3af': 'Grey',
};

// Falls back to the hex value for a custom colour that isn't in the palette.
export function colorName(hex) {
  const normalized = normalizeHex(hex);
  return (normalized && COLOR_NAMES[normalized]) ?? hex;
}

// ── Contrast utilities ──────────────────────────────────────────────────────
// Colours here are user-configurable and travel through imports, so every one
// of these is tolerant by design: malformed input returns null (or a fallback)
// and never throws during render.

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Normalize to lowercase '#rrggbb', or null. Accepts 3-, 6- and 8-digit
 *  (alpha dropped) forms, with or without the leading hash. */
export function normalizeHex(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  const match = HEX_RE.exec(trimmed);
  if (!match) return null;
  let body = match[1].toLowerCase();
  if (body.length === 3) body = body.split('').map(ch => ch + ch).join('');
  return `#${body.slice(0, 6)}`;
}

export function hexToRgb(input) {
  const hex = normalizeHex(input);
  if (!hex) return null;
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(input) {
  const rgb = hexToRgb(input);
  if (!rgb) return null;
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** WCAG contrast ratio, 1 to 21. Order-independent. */
export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return null;
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export const FALLBACK_COLOR = '#9ca3af';

/** A usable colour for any input — imported junk included. */
export function safeColor(input, fallback = FALLBACK_COLOR) {
  return normalizeHex(input) ?? fallback;
}

/**
 * Black or white text for a solid background, whichever contrasts more.
 *
 * This always clears WCAG AA (4.5:1). The worst possible background is the
 * luminance where black and white tie, and that tie is ≈4.58:1 — so no solid
 * colour, including an imported custom one, can drop below the threshold.
 * A malformed colour resolves through safeColor() first rather than throwing.
 */
export function foregroundFor(background, fallback = FALLBACK_COLOR) {
  const bg = safeColor(background, fallback);
  const onBlack = contrastRatio('#000000', bg);
  const onWhite = contrastRatio('#ffffff', bg);
  if (onBlack === null || onWhite === null) return '#ffffff';
  return onBlack >= onWhite ? '#000000' : '#ffffff';
}

export function getMemberColor(index) {
  return MEMBER_COLORS[index % MEMBER_COLORS.length];
}

// Tolerant of junk because it runs in a render path (PriorityBadge) and colors
// can arrive from imported data — a bad value should tint wrong, not throw.
export function hexToRgba(hex, alpha = 1) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return `rgba(156, 163, 175, ${alpha})`;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
