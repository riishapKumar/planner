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
`npm run build` passed.

Real browser layout, pointer and Tab navigation, painted contrast, nested overlay
visibility, both themes, and viewport coverage are recorded in the final Phase 0
acceptance record. jsdom results alone do not establish those properties.
