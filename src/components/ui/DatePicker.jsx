import { useState, useEffect, useLayoutEffect, useRef, useId } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, X, Calendar } from 'lucide-react';
import {
  format, parseISO, addMonths, subMonths, addDays, addWeeks,
  isSameDay, isToday, startOfWeek, endOfWeek,
  setMonth, setYear, setDate, getMonth, getYear, getDate, getDaysInMonth,
} from 'date-fns';
import { getCalendarDays } from '../../utils/dates';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { useEscapeClose } from '../../hooks/useEscapeClose';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = [
  { short: 'Su', full: 'Sunday' }, { short: 'Mo', full: 'Monday' }, { short: 'Tu', full: 'Tuesday' },
  { short: 'We', full: 'Wednesday' }, { short: 'Th', full: 'Thursday' }, { short: 'Fr', full: 'Friday' },
  { short: 'Sa', full: 'Saturday' },
];

// Day cells announce a complete date ("Tuesday, 3 March 2026") rather than a
// bare number — a grid of "1, 2, 3…" tells a screen-reader user nothing about
// which month they are in, and adjacent-month days are indistinguishable.
const dayLabel = (d) => format(d, 'EEEE, d MMMM yyyy');

// Local-only date key. parseISO/format keep everything in local time; going via
// toISOString here would shift the date for anyone west of UTC.
const toKey = (d) => format(d, 'yyyy-MM-dd');

export function DatePicker({ value, onChange, placeholder = 'Pick a date', monthOnly = false, compact = false, clearable = !monthOnly }) {
  const [open, setOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => (value ? parseISO(value) : new Date()));
  const [mode, setMode] = useState('days');       // 'days' | 'months' | 'years'
  const [yearPage, setYearPage] = useState(() => Math.floor((value ? getYear(parseISO(value)) : getYear(new Date())) / 12) * 12);
  // The one day inside the grid's tab sequence (roving tabindex).
  const [focusedDay, setFocusedDay] = useState(() => (value ? parseISO(value) : new Date()));
  const triggerRef = useRef(null);
  const popupRef = useRef(null);
  const [popupLeft, setPopupLeft] = useState(0);
  // Which control the next render should focus: 'day' | 'month' | 'year'.
  // One ref for all three modes — a day-only flag left month and year mode
  // with no focus at all.
  const focusTarget = useRef(null);
  const dialogId = useId();

  const close = ({ restoreFocus = false } = {}) => {
    setOpen(false);
    setMode(monthOnly ? 'months' : 'days');
    if (restoreFocus) triggerRef.current?.focus();
  };

  const ref = useOutsideClick(() => close(), open);
  // Keep the shared popup inside the viewport, including toolbar triggers
  // that wrap near a phone's right edge. Normal field alignment is unchanged.
  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const anchor = ref.current?.getBoundingClientRect();
      const width = popupRef.current?.getBoundingClientRect().width;
      if (!anchor || !width) return;
      const left = Math.max(8, Math.min(anchor.left, document.documentElement.clientWidth - width - 8));
      setPopupLeft(left - anchor.left);
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [open, ref]);
  // Shared Escape stack: closes this popover only, leaving the drawer open.
  useEscapeClose(open, () => close({ restoreFocus: true }));

  useEffect(() => { if (value) setViewDate(parseISO(value)); }, [value]);

  const selected = value ? parseISO(value) : null;
  const curMonth = getMonth(viewDate);
  const curYear = getYear(viewDate);
  const calDays = getCalendarDays(curYear, curMonth);
  const years = Array.from({ length: 12 }, (_, i) => yearPage + i);

  const openPicker = () => {
    // Focus starts on the selected date, else today — the day the user is most
    // likely to want, and never an arbitrary corner of the grid.
    const start = value ? parseISO(value) : new Date();
    setFocusedDay(start);
    setViewDate(start);
    setMode(monthOnly ? 'months' : 'days');
    focusTarget.current = monthOnly ? 'month' : 'day';
    setOpen(true);
  };

  // Move DOM focus to whatever the last interaction asked for. Runs after the
  // new mode has rendered, so the target element exists.
  const FOCUS_SELECTORS = { day: '[data-focusday="true"]', month: '[data-focusmonth="true"]', year: '[data-focusyear="true"]' };
  useEffect(() => {
    if (!open || !focusTarget.current) return;
    const el = popupRef.current?.querySelector(FOCUS_SELECTORS[focusTarget.current]);
    if (el) { el.focus(); focusTarget.current = null; }
  });

  // Keep the roving tab stop inside the rendered month. Toolbar navigation
  // used to move only the view, so after one step focusedDay was no longer
  // rendered and the grid had NO tab stop — unreachable by keyboard.
  const clampToMonth = (day, view) => setDate(view, Math.min(getDate(day), getDaysInMonth(view)));

  // date-fns setYear(2028-02-29, 2029) returns 2029-03-01: changing the year of
  // a leap day silently rolls it into March, so the picker jumped a month and
  // could focus a day the user never navigated to. Move to the 1st first, then
  // clamp the day to the destination month — which leaves every non-leap date
  // (including month-ends like 31 March) exactly where it was.
  const setClampedYear = (date, year) => {
    const originalDay = getDate(date);
    const base = setYear(setDate(date, 1), year);
    return setDate(base, Math.min(originalDay, getDaysInMonth(base)));
  };

  const goToView = (next) => {
    setViewDate(next);
    setFocusedDay(d => clampToMonth(d, next));
    // Focus stays on the toolbar button the user just pressed — only the tab
    // stop moves.
  };

  const moveFocus = (next) => {
    focusTarget.current = 'day';
    setFocusedDay(next);
    // Follow the focus across a month boundary so the day stays visible.
    if (getMonth(next) !== getMonth(viewDate) || getYear(next) !== getYear(viewDate)) setViewDate(next);
  };

  const pick = (d) => { onChange(toKey(d)); close({ restoreFocus: true }); };

  const onGridKeyDown = (e) => {
    const key = e.key;
    const handlers = {
      ArrowLeft: () => addDays(focusedDay, -1),
      ArrowRight: () => addDays(focusedDay, 1),
      ArrowUp: () => addWeeks(focusedDay, -1),
      ArrowDown: () => addWeeks(focusedDay, 1),
      Home: () => startOfWeek(focusedDay),
      End: () => endOfWeek(focusedDay),
      PageUp: () => subMonths(focusedDay, 1),
      PageDown: () => addMonths(focusedDay, 1),
    };
    if (handlers[key]) { e.preventDefault(); moveFocus(handlers[key]()); return; }
    if (key === 'Enter' || key === ' ') { e.preventDefault(); pick(focusedDay); }
  };

  const pickMonth = (m) => {
    const next = setMonth(viewDate, m);
    // Schedule selects a displayed month, not a task's day. The same popup,
    // year navigation and focus behavior serve both date-control contexts.
    if (monthOnly) { pick(setDate(next, 1)); return; }
    setViewDate(next);
    // The tab stop has to land on a day that exists in the chosen month.
    setFocusedDay(d => clampToMonth(d, next));
    focusTarget.current = 'day';
    setMode('days');
  };
  const pickYear = (y) => {
    const next = setClampedYear(viewDate, y);
    setViewDate(next);
    setFocusedDay(d => clampToMonth(d, next));
    setYearPage(Math.floor(y / 12) * 12);
    focusTarget.current = 'month';
    setMode('months');
  };

  const triggerLabel = selected
    ? `${placeholder}: ${format(selected, monthOnly ? 'MMMM yyyy' : 'd MMMM yyyy')}`
    : `${placeholder}: none selected`;

  return (
    <div className="relative" ref={ref}>
      {/* Trigger. Clear is a sibling button, not a child: a <span role="button">
          nested inside the trigger was invalid HTML and unreachable by keyboard,
          so the date could be set but never cleared without a mouse. */}
      <div
        className={`flex items-center gap-2 text-sm rounded-lg border transition-all ${compact ? 'px-2 py-1.5 font-semibold bg-transparent' : 'w-full px-3 py-2 bg-white dark:bg-gray-800'}
          ${open
            ? 'border-blue-400 ring-2 ring-blue-500/20 dark:border-blue-500'
            : compact ? 'border-transparent hover:bg-gray-100 dark:hover:bg-gray-800' : 'border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600'
          }`}
      >
        <button
          ref={triggerRef}
          type="button"
          onClick={() => (open ? close() : openPicker())}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? dialogId : undefined}
          aria-label={triggerLabel}
          className="flex items-center gap-2 flex-1 min-w-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
        >
          {!compact && <Calendar size={13} className="text-gray-400 flex-shrink-0" />}
          <span aria-live={monthOnly ? 'polite' : undefined} className={`flex-1 truncate ${selected ? 'text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}>
            {selected ? format(selected, monthOnly ? 'MMMM yyyy' : 'MMM d, yyyy') : placeholder}
          </span>
          {compact && <ChevronDown size={13} className="text-gray-500 dark:text-gray-400 flex-shrink-0" />}
        </button>
        {selected && clearable && (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={`Clear ${placeholder.toLowerCase()}`}
            className="flex-shrink-0 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {open && (
        <div
          id={dialogId}
          role="dialog"
          aria-modal="false"
          aria-label={`Choose ${placeholder.toLowerCase()}`}
          ref={popupRef}
          style={{ left: popupLeft }}
          className="absolute top-full mt-1.5 z-50 bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 p-3 w-60 max-w-[calc(100vw-1rem)] animate-fade-in"
        >

          {/* ── DAYS VIEW ──────────────────────────── */}
          {mode === 'days' && <>
            <div className="flex items-center justify-between mb-2">
              <button type="button" onClick={() => goToView(subMonths(viewDate, 1))}
                aria-label={`Previous month, ${format(subMonths(viewDate, 1), 'MMMM yyyy')}`}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
                <ChevronLeft size={13} />
              </button>
              {/* Clicking header drills into month/year picker */}
              <button type="button" onClick={() => { focusTarget.current = 'month'; setMode('months'); }}
                aria-label={`${format(viewDate, 'MMMM yyyy')}. Choose a different month`}
                className="text-xs font-semibold text-gray-800 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors px-2 py-0.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
                {format(viewDate, 'MMMM yyyy')}
              </button>
              <button type="button" onClick={() => goToView(addMonths(viewDate, 1))}
                aria-label={`Next month, ${format(addMonths(viewDate, 1), 'MMMM yyyy')}`}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
                <ChevronRight size={13} />
              </button>
            </div>

            {/* The grid owns arrow-key navigation for its cells (the APG
                pattern). tabIndex -1 keeps it out of the tab sequence while
                still being a valid focus target — the roving tab stop lives on
                whichever day is current. */}
            <div
              role="grid"
              tabIndex={-1}
              aria-label={format(viewDate, 'MMMM yyyy')}
              onKeyDown={onGridKeyDown}
            >
              <div role="row" className="grid grid-cols-7 mb-1">
                {DOW.map(d => (
                  <div key={d.short} role="columnheader" aria-label={d.full}
                    className="text-center text-[9px] font-semibold text-gray-500 dark:text-gray-400 py-1">
                    {d.short}
                  </div>
                ))}
              </div>
              {Array.from({ length: calDays.length / 7 }, (_, week) => (
                <div key={week} role="row" className="grid grid-cols-7 gap-0.5">
                  {calDays.slice(week * 7, week * 7 + 7).map((day) => {
                    const inMonth = getMonth(day) === curMonth;
                    const isSel = selected && isSameDay(day, selected);
                    const todayDay = isToday(day);
                    const isFocusDay = isSameDay(day, focusedDay);
                    return (
                      <button
                        key={toKey(day)}
                        type="button"
                        role="gridcell"
                        aria-label={dayLabel(day)}
                        aria-selected={!!isSel}
                        aria-current={todayDay ? 'date' : undefined}
                        data-focusday={isFocusDay ? 'true' : undefined}
                        // Roving tabindex: exactly one day is in the tab order.
                        tabIndex={isFocusDay ? 0 : -1}
                        onClick={() => pick(day)}
                        onFocus={() => setFocusedDay(day)}
                        className={`w-full aspect-square flex items-center justify-center text-[11px] rounded-lg transition-all font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500
                          ${isSel ? 'bg-blue-600 text-white shadow-sm'
                          : todayDay ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold'
                          : inMonth ? 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                          : 'text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50'
                          }`}
                      >
                        {format(day, 'd')}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700 flex gap-2">
              <button type="button" onClick={() => pick(new Date())}
                className="flex-1 text-xs text-center text-blue-600 hover:text-blue-700 dark:text-blue-400 font-medium py-1 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors">
                Today
              </button>
              {selected && clearable && (
                <button type="button" onClick={() => { onChange(null); close({ restoreFocus: true }); }}
                  className="flex-1 text-xs text-center text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 font-medium py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors">
                  Clear
                </button>
              )}
            </div>
          </>}

          {/* ── MONTHS VIEW ────────────────────────── */}
          {mode === 'months' && <>
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={() => { focusTarget.current = 'month'; goToView(setClampedYear(viewDate, curYear - 1)); }}
                aria-label={`Previous year, ${curYear - 1}`}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
                <ChevronLeft size={13} />
              </button>
              <button type="button" onClick={() => { setYearPage(Math.floor(curYear / 12) * 12); focusTarget.current = 'year'; setMode('years'); }}
                aria-label={`${curYear}. Choose a different year`}
                className="text-xs font-semibold text-gray-800 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 transition-colors px-2 py-0.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
                {curYear}
              </button>
              <button type="button" onClick={() => { focusTarget.current = 'month'; goToView(setClampedYear(viewDate, curYear + 1)); }}
                aria-label={`Next year, ${curYear + 1}`}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
                <ChevronRight size={13} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {MONTHS.map((m, i) => (
                <button key={m} type="button" onClick={() => pickMonth(i)}
                  aria-label={`${MONTHS_FULL[i]} ${curYear}`}
                  aria-current={i === curMonth ? 'true' : undefined}
                  data-focusmonth={i === curMonth ? 'true' : undefined}
                  className={`py-2 text-xs font-medium rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500
                    ${i === curMonth ? 'bg-blue-600 text-white' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                >
                  {m}
                </button>
              ))}
            </div>
          </>}

          {/* ── YEARS VIEW ─────────────────────────── */}
          {mode === 'years' && <>
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={() => { focusTarget.current = 'year'; setYearPage(p => p - 12); }}
                aria-label={`Previous years, ${yearPage - 12} to ${yearPage - 1}`}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
                <ChevronLeft size={13} />
              </button>
              <span className="text-xs font-semibold text-gray-800 dark:text-gray-200">{yearPage} – {yearPage + 11}</span>
              <button type="button" onClick={() => { focusTarget.current = 'year'; setYearPage(p => p + 12); }}
                aria-label={`Next years, ${yearPage + 12} to ${yearPage + 23}`}
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 transition-colors">
                <ChevronRight size={13} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {years.map(y => (
                <button key={y} type="button" onClick={() => pickYear(y)}
                  aria-label={String(y)}
                  aria-current={y === curYear ? 'true' : undefined}
                  data-focusyear={y === Math.min(Math.max(curYear, yearPage), yearPage + 11) ? 'true' : undefined}
                  className={`py-2 text-xs font-medium rounded-xl transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500
                    ${y === curYear ? 'bg-blue-600 text-white' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                >
                  {y}
                </button>
              ))}
            </div>
          </>}
          {monthOnly && (
            <div className="mt-2 pt-2 border-t border-gray-100 dark:border-gray-700">
              <button type="button" onClick={() => pick(setDate(new Date(), 1))}
                className="w-full text-xs font-medium text-blue-600 dark:text-blue-400 py-1 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-900/20">
                This month
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
