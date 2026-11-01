# Phase 0C.2 — Schedule

Starting commit: `fe8e241557a10f9a502e15d44d0437bdcd741216` (the existing contrast
corrections combined with the agent-documentation refresh).

## Baseline defects

The previous implementation rendered the seven-column calendar at phone widths,
limited each day to three task controls, and rendered the remaining count as a
noninteractive paragraph. Its empty state considered scheduled tasks anywhere in
the plan, so it could not distinguish an empty selected month from a filtered-out
month. Calendar pills also faded their text on hover.

## Changes

- Below 768 CSS pixels, Schedule renders an agenda for the selected month, grouped
  by local due date. All matching tasks appear, with wrapping full titles,
  explicit completion status, and the existing priority badge.
- At 768 CSS pixels and above, the existing month grid and priority legend remain.
  Overflow is now a named button (for example, “2 more tasks for February 29,
  2028”) opening the complete date list in the existing Modal.
- List task controls open the existing task-detail editor. The date list remains
  mounted so dismissing the editor returns focus to its task control; dismissing
  the list returns focus to its overflow trigger. Escape uses the shared overlay
  stack, closing one layer at a time.
- `App` passes `taskDetailOpen` to Schedule so the underlying Schedule and date
  list become inert and hidden from assistive technology while the task drawer
  is open. This integration wiring accompanies the final stacked change because
  the storage change also edits `App`.
- Previous month, next month, and Today remain available in both presentations.
  Search and filters use the same `applyFilters` path as Board. Empty states
  distinguish no tasks due in the selected month from no matching scheduled
  tasks under current filters.
- Grouping compares canonical local `yyyy-MM-dd` strings. Month navigation uses
  local calendar constructors; it performs no UTC conversion or persisted-format
  change. Schema version 5 and existing backup compatibility are unchanged.

## Verification

Eight new Schedule integration tests cover overflow access, nested Escape and
focus restoration, long accessible titles, the complete mobile agenda,
completion and priority information, filtering, distinct empty states,
December/January and leap-day transitions, and responsive presentation changes.
The mobile agenda also passes the structural axe rules meaningful in jsdom.

Targeted command:

```text
npm run test:run -- src/components/schedule/ScheduleView.test.jsx src/test/opacityContrast.test.jsx src/test/a11y.test.jsx src/test/flows.test.jsx
```

Result: 4 files, 77 tests passed. `npm run lint` passed with zero warnings.
`npm run build` passed. The complete Vitest suite at this increment passed:
36 files, 811 tests.

`e2e/schedule.spec.js` adds real-browser checks using the shared deterministic
fixture (February 15, 2028, America/Los_Angeles; clean isolated storage). The
focused Chromium run passed 14 cases, with two desktop-overflow cases explicitly
skipped on phones because the agenda already exposes every task. It ran at
1440 × 1000 and 390 × 844 CSS pixels in both light and dark themes. Phone results
are browser device emulation, not physical-device testing.

The browser cases cover the complete phone agenda and long-title opening,
completion and priority text, named month controls, empty-vs-filtered states,
clearing global search, leap-day and year navigation, real Tab arrival at the
desktop overflow trigger with a visible computed outline, Enter/Space/pointer
activation, opening all five tasks, nested Escape, and focus returning through
both overlay layers. They also check that Schedule does not cause page-level
horizontal overflow. The browser console/page-error guard reported no unexpected
application errors. The new browser test file passes ESLint with zero warnings.

Focused browser command (using the shared Playwright configuration):

```text
node node_modules/@playwright/test/cli.js test e2e/schedule.spec.js --project=chromium-*
```

Painted contrast measurements, other viewport widths, WebKit, and the integrated
underlay-inert behavior are recorded in the final Phase 0 acceptance record.
This focused run does not establish universal accessibility compliance.
