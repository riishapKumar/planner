# Phase 0C.3 — responsive Gantt

Starting commit: `fe8e241557a10f9a502e15d44d0437bdcd741216` (contrast corrections
from `44a68e1` plus documentation refresh from `89c78d7`). This increment depends
on the contrast/documentation baseline and is stacked after Schedule for review.

## Defects and changes

- The 240px name column left only 80px for the timeline at a 320px viewport.
  It now uses 128px below 768px, with a named button to collapse it to 44px.
  Desktop retains its 240px column. Full task names remain in accessible button
  names and titles; either name buttons or bars open the existing editor.
- Independent name/timeline vertical scrollers could show different rows. A
  single chart viewport now owns both scroll axes, with sticky name cells and a
  sticky header. Each task name and bar share one DOM row and a fixed 44px height.
  The named, focusable viewport supports native keyboard scrolling.
- Bars previously only opened from pointerup. Native button clicks now handle
  mouse, tap, Enter and Space once. Pointerup only commits a primary mouse drag.
  Touch and pen keep native panning and use the editor for date changes. Moved
  drags suppress their synthetic click; pointer cancellation and lost capture
  abort without saving dates. Milestones have a 32px target and neutral outline.
- The timeline range now includes either endpoint of a task: overdue due-only
  milestones and distant start-only tasks previously could lie outside the range.
- All bucket/priority colors rendered here pass through `safeColor()`.

## Reproduced progress-fill contrast defect

Neutral title text alone did not guarantee contrast: a 40% progress layer on top
of a priority tint could darken a light-theme bar or brighten a dark-theme bar.
The reproduction uses an incomplete task whose single checklist item is complete,
so progress covers the entire title without switching to the completed-task grey.

Chromium computed foreground/background values were composited with their actual
alpha values. Measurements below use the worst-case custom colors, a black
priority in light theme and white priority in dark theme. The progress layer is
now bounded at 20%. The base priority tint is unchanged.

| Theme/custom priority | Before, default | After, default | After, hover |
| --- | ---: | ---: | ---: |
| Light / black | 3.872:1 | 6.616:1 | 5.332:1 |
| Dark / white | 3.222:1 | 5.650:1 | 5.137:1 |

The target is 4.5:1 for this small text. This measures the specified rendered
layers; it is not a claim of universal accessibility compliance. Regression
coverage composes the layers taken from rendered style/class contracts because
jsdom does not paint. Real-browser checks remain required alongside it.

## Verification completed for this increment

- 17 targeted Gantt tests passed. Coverage includes native Enter/Space, mouse
  click, mouse drag across leap day, due-only updates, pointer cancellation,
  lost capture, touch/pen gestures, pointer identity, collapse, timeline range,
  malformed colors and the progress contrast reproduction.
- Existing opacity, contrast, interaction-flow and axe suites plus the initial
  Gantt tests passed together: 104 tests. The two progress math tests were added
  and passed afterward in the targeted run.
- Targeted ESLint passed with zero warnings. Production build passed. No runtime
  dependencies were added by this increment.
- Real Chromium checks used browser viewport emulation at 320, 390, 768 and
  1440px, in both themes, with fixed local date/time and 30 deterministic tasks.
  `document.documentElement.scrollWidth` equaled the viewport width in all eight
  combinations. The task column measured 128px below 768px and 240px at/above it.
  After vertical scroll of 300px and horizontal scroll of 350px, each checked
  name/timeline cell pair had identical Y coordinates, and names stayed pinned
  to the chart's left edge. Mobile/desktop screenshots were inspected.

## Browser regression coverage

`e2e/gantt.spec.js` adds six journeys using the shared deterministic fixture and
isolated browser contexts. Chromium verified 20 relevant cases across both themes
at desktop (1440px) and emulated phone (390px) sizes; four mouse/touch cases were
intentionally excluded where the input mode does not apply. WebKit verified the
same applicable journeys (18 cases across full and targeted runs; six deliberate
input-mode exclusions). Final combined-suite/CI results belong to the integration
acceptance record.

Coverage includes compact/collapsed names, phone tap to the existing editor,
internal scrolling, row alignment with 25 tasks, zoom and bucket collapse, real Tab
navigation and visible focus, native Enter/Space on dated bars and milestones,
mouse date changes, pointer cancellation, local-date changes through the editor,
and measured progress layers in default and hover states. Chromium phone checks
send real CDP touch events starting on a bar, verify native horizontal panning,
and read unchanged dates through the editor afterward. The mouse-cancellation
check injects `pointercancel` into a real captured mouse gesture because
Playwright has no mouse cancellation method.

Mobile WebKit does not support Playwright's `mouse.wheel`, so its alignment case
uses the named viewport's native keyboard scrolling. Touch panning is therefore
verified with Chromium, not claimed as physical Safari/iPhone testing. Failure
traces/screenshots and unexpected-browser-error assertions use the shared harness.

## Integration acceptance and limitations

The root browser suite must still verify the combined application and desktop
200% zoom. All phone checks here use browser/device emulation, not a physical
phone. Touch/pen deliberately reschedule through the existing editor rather than
dragging. No new scheduling features were added.

Persistence stays schema version 5. This increment changes neither canonical
task data nor migration/ownership policy. CI status and the final pushed SHA are
recorded in the stacked PR/final acceptance record after integration.
