import { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, X, Calendar } from 'lucide-react';
import {
  format, parseISO, addMonths, subMonths, isSameDay, isToday,
  setMonth, setYear, getMonth, getYear,
} from 'date-fns';
import { getCalendarDays } from '../../utils/dates';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { useEscapeClose } from '../../hooks/useEscapeClose';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW   = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function DatePicker({ value, onChange, placeholder = 'Pick a date' }) {
  const [open, setOpen]         = useState(false);
  const [viewDate, setViewDate]  = useState(() => value ? parseISO(value) : new Date());
  const [mode, setMode]          = useState('days');       // 'days' | 'months' | 'years'
  const [yearPage, setYearPage]  = useState(() => Math.floor((value ? getYear(parseISO(value)) : getYear(new Date())) / 12) * 12);
  const ref = useOutsideClick(() => { setOpen(false); setMode('days'); }, open);
  // Shared Escape stack: closes this popover only, leaving the drawer open.
  useEscapeClose(open, () => { setOpen(false); setMode('days'); });

  useEffect(() => { if (value) setViewDate(parseISO(value)); }, [value]);

  const selected  = value ? parseISO(value) : null;
  const curMonth  = getMonth(viewDate);
  const curYear   = getYear(viewDate);

  // — Day grid (same helper the Schedule calendar uses) ————————
  const calDays = getCalendarDays(curYear, curMonth);

  // — Year page (12 years at a time) ————————————
  const years = Array.from({ length: 12 }, (_, i) => yearPage + i);

  const pickMonth = (m) => { setViewDate(d => setMonth(d, m)); setMode('days'); };
  const pickYear  = (y) => { setViewDate(d => setYear(d, y)); setYearPage(Math.floor(y / 12) * 12); setMode('months'); };

  return (
    <div
      className="relative"
      ref={ref}
    >
      {/* Trigger. Clear is a sibling button, not a child: a <span role="button">
          nested inside the trigger was invalid HTML and unreachable by keyboard,
          so the date could be set but never cleared without a mouse. */}
      <div
        className={`w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg border bg-white dark:bg-gray-800 transition-all
          ${open
            ? 'border-blue-400 ring-2 ring-blue-500/20 dark:border-blue-500'
            : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
          }`}
      >
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label={selected ? `${placeholder}: ${format(selected, 'MMM d, yyyy')}` : placeholder}
          className="flex items-center gap-2 flex-1 min-w-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
        >
          <Calendar size={13} className="text-gray-400 flex-shrink-0" />
          <span className={`flex-1 truncate ${selected ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
            {selected ? format(selected, 'MMM d, yyyy') : placeholder}
          </span>
        </button>
        {selected && (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={`Clear ${placeholder.toLowerCase()}`}
            className="flex-shrink-0 text-gray-300 hover:text-gray-500 dark:hover:text-gray-400 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute top-full left-0 mt-1.5 z-50 bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-3 w-60 animate-fade-in">

          {/* ── DAYS VIEW ──────────────────────────── */}
          {mode === 'days' && <>
            <div className="flex items-center justify-between mb-2">
              <button type="button" onClick={() => setViewDate(d => subMonths(d, 1))}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 transition-colors">
                <ChevronLeft size={13} />
              </button>
              {/* Clicking header drills into month/year picker */}
              <button type="button" onClick={() => setMode('months')}
                className="text-xs font-semibold text-gray-800 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors px-2 py-0.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
                {format(viewDate, 'MMMM yyyy')}
              </button>
              <button type="button" onClick={() => setViewDate(d => addMonths(d, 1))}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 transition-colors">
                <ChevronRight size={13} />
              </button>
            </div>

            <div className="grid grid-cols-7 mb-1">
              {DOW.map(d => (
                <div key={d} className="text-center text-[9px] font-semibold text-gray-400 dark:text-gray-500 py-1">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5">
              {calDays.map((day, i) => {
                const inMonth  = getMonth(day) === curMonth;
                const isSel    = selected && isSameDay(day, selected);
                const todayDay = isToday(day);
                return (
                  <button key={i} type="button"
                    onClick={() => { onChange(format(day, 'yyyy-MM-dd')); setOpen(false); setMode('days'); }}
                    className={`w-full aspect-square flex items-center justify-center text-[11px] rounded-lg transition-all font-medium
                      ${isSel    ? 'bg-blue-600 text-white shadow-sm'
                      : todayDay ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold'
                      : inMonth  ? 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                                 : 'text-gray-300 dark:text-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700/50'
                      }`}
                  >
                    {format(day, 'd')}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 flex gap-2">
              <button type="button" onClick={() => { onChange(format(new Date(), 'yyyy-MM-dd')); setOpen(false); }}
                className="flex-1 text-xs text-center text-blue-600 hover:text-blue-700 dark:text-blue-400 font-medium py-1 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors">
                Today
              </button>
              {selected && (
                <button type="button" onClick={() => { onChange(null); setOpen(false); }}
                  className="flex-1 text-xs text-center text-gray-500 hover:text-red-500 font-medium py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors">
                  Clear
                </button>
              )}
            </div>
          </>}

          {/* ── MONTHS VIEW ────────────────────────── */}
          {mode === 'months' && <>
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={() => setViewDate(d => setYear(d, curYear - 1))}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 transition-colors">
                <ChevronLeft size={13} />
              </button>
              <button type="button" onClick={() => { setYearPage(Math.floor(curYear / 12) * 12); setMode('years'); }}
                className="text-xs font-semibold text-gray-800 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors px-2 py-0.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
                {curYear}
              </button>
              <button type="button" onClick={() => setViewDate(d => setYear(d, curYear + 1))}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 transition-colors">
                <ChevronRight size={13} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {MONTHS.map((m, i) => (
                <button key={m} type="button" onClick={() => pickMonth(i)}
                  className={`py-2 text-xs font-medium rounded-xl transition-colors
                    ${i === curMonth
                      ? 'bg-blue-600 text-white'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </>}

          {/* ── YEARS VIEW ─────────────────────────── */}
          {mode === 'years' && <>
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={() => setYearPage(p => p - 12)}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 transition-colors">
                <ChevronLeft size={13} />
              </button>
              <span className="text-xs font-semibold text-gray-600 dark:text-gray-400">
                {yearPage} – {yearPage + 11}
              </span>
              <button type="button" onClick={() => setYearPage(p => p + 12)}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 transition-colors">
                <ChevronRight size={13} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {years.map(y => (
                <button key={y} type="button" onClick={() => pickYear(y)}
                  className={`py-2 text-xs font-medium rounded-xl transition-colors
                    ${y === curYear
                      ? 'bg-blue-600 text-white'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </>}

        </div>
      )}
    </div>
  );
}
