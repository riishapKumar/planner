import { Check } from 'lucide-react';
import { colorName, safeColor, foregroundFor } from '../../utils/colors';

const SIZES = {
  sm: { box: 'w-5 h-5', icon: 11 },
  md: { box: 'w-6 h-6', icon: 12 },
  lg: { box: 'w-7 h-7', icon: 14 },
};

/**
 * One shared colour picker for every panel — labels, priorities, members, plans
 * and buckets. Previously each panel hand-rolled its own swatch row and they
 * drifted: unnamed buttons, selection shown only by a border colour, no focus
 * ring. Centralising it means an accessibility fix lands everywhere at once.
 *
 * Each swatch carries:
 *  - a human-readable name (colorName), never a bare hex
 *  - aria-pressed for selected state
 *  - a check mark, so selection is not signalled by colour alone
 *  - a visible focus ring
 *
 * `colors` accepts plain hex strings or { name, value } records (PLAN_COLORS).
 */
export function ColorSwatchGroup({ colors, value, onChange, label = 'Colour', size = 'md', className = '' }) {
  const { box, icon } = SIZES[size] ?? SIZES.md;
  const list = colors.map(c => (typeof c === 'string' ? { value: c, name: colorName(c) } : { value: c.value, name: c.name ?? colorName(c.value) }));
  const current = safeColor(value, null);

  return (
    <div role="group" aria-label={label} className={`flex flex-wrap gap-1.5 ${className}`}>
      {list.map(({ value: hex, name }) => {
        const selected = safeColor(hex, null) === current;
        return (
          <button
            key={hex}
            type="button"
            onClick={() => onChange(hex)}
            aria-label={name}
            aria-pressed={selected}
            className={`${box} rounded-full border-2 flex items-center justify-center transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-gray-800 ${
              selected ? 'border-gray-800 dark:border-white scale-110' : 'border-gray-500 dark:border-gray-400'
            }`}
            style={{ backgroundColor: safeColor(hex) }}
          >
            {/* The tick is drawn in whichever of black/white reads on this
                swatch, so it stays visible on yellow as well as on navy. */}
            {selected && <Check size={icon} style={{ color: foregroundFor(hex) }} />}
          </button>
        );
      })}
    </div>
  );
}
