# Phase 0 final correction — desktop zoom readiness

Starting product/test commit: `0a2e24e5cfc6389d6a9303715f8def33a5df4e94`.
This correction changes the viewport test and this record. It changes no product
layout, persistence format or schema version.

## What CI actually ran

[CI run 41273652870](https://github.com/riishapKumar/planner/actions/runs/41273652870)
ran the Chromium BFCache and native desktop browser-zoom tests through
`npm run test:e2e`. Claims that CI did not run those probes were incorrect.
WebKit is checked locally and was not part of that job.

The log confirms a first-attempt failure in the light-desktop 200% zoom case,
inside the Schedule call to `openAndCloseTask`: drawer right edge **1296**, allowed
maximum **721**. That case passed on retry. The final job summary was **107
passed, one flaky, eight skipped**; its success does not mean a clean first pass.

No run artifacts are available from GitHub's artifacts endpoint. The workflow's
upload step had `if: failure()` and was skipped after the retried job succeeded.
The historical failing frame therefore cannot be inspected directly. The raw
job log was retained in the investigation evidence outside the repository.

## Independently reproduced cause

The drawer has a 576px maximum width and opens with `slideIn`, from
`translateX(100%)` to its normal right-aligned position. At actual browser zoom
200%, the desktop viewport is 720 CSS pixels. A pending first animation frame
therefore has right edge `720 + 576 = 1296`, exactly the CI observation.

Real installed Chrome was set to 200% through its native Settings combobox,
not CSS zoom or mobile page scaling. Measurements confirmed `innerWidth = 720`,
device pixel ratio 2, `visualViewport.scale = 1`, and CSS zoom 1.

A mutation observer sampled each newly mounted drawer; animation-frame samples
then followed it until the animation finished and its position stabilized. No
animation was paused, prolonged or disabled. Board, Schedule and Gantt were each
opened three times in light/dark themes with both motion preferences: 36 mounts.

| Observed state | X | Right | Transform | Animation state |
| --- | ---: | ---: | --- | --- |
| Initial mounted frame | 720 | 1296 | `matrix(1, 0, 0, 1, 576, 0)` | pending/running; current time 0; progress 0 |
| Finished, stable frame | 144 | 720 | `none` | no active animation |

Every mount reached the correct final containment. The reduced-motion duration
was only `1e-05s` (0.01ms), but the browser still exposed the pending initial
keyframe before advancing its animation timeline. Normal motion used 0.2 seconds.
An element can satisfy Playwright visibility and input-value assertions during
this interval; neither assertion establishes settled geometry.

Within the sampled runs, the old immediate-bound sequence failed 16/18 reduced
motion opens and 18/18 normal motion opens. Separately, the unchanged test passed
20 uninstrumented repetitions (10 per theme, retries zero). Those clean local
repetitions are reported separately from the instrumented reproduction; they do
not erase the CI failure or establish that the race was absent.

The reproduced failure is a readiness race, rather than a persistent drawer
layout overflow. Its geometry and animation state account for the logged value.
The unavailable CI trace limits what can be asserted about that historical
frame; no post-animation containment defect was observed in this investigation.

## Correction

`openAndCloseTask` now waits for observable drawer readiness before reading final
bounds: no pending/running opening animation, an identity transform, matching
geometry on consecutive animation-frame samples, and containment within the
existing threshold. The original assertions remain unchanged: left at least -1
CSS pixel and right at most `innerWidth + 1`.

The wait polls actual browser state; it adds no arbitrary sleep, retry increase,
relaxed threshold or skipped scenario. A drawer that never becomes correctly
contained still fails, with its last geometry and animation state in the error.
Zoom runs retain the native factor/DPR/viewport checks and now exercise Board,
Schedule and Gantt with both normal and reduced motion. Settled geometry and
screenshots are attached for each view and motion preference.

## Verification

All focused runs used retries **zero**, not the CI retry allowance. The corrected
native zoom case was repeated ten times for each desktop theme. Every repetition
exercised normal and reduced motion across all three views: 40 theme/motion
journeys and 120 drawer opens.

| Run | First-attempt passes | Failures | Flaky | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Unchanged native-zoom test, 10 repeats per theme | 20 | 0 | 0 | 0 |
| Corrected native-zoom test, both motion modes, 10 repeats per theme | 20 | 0 | 0 | 0 |
| Corrected 320/390/768/1440px matrix, Chromium and WebKit, both themes/pointer contexts | 32 | 0 | 0 | 0 |

The corrected zoom repetitions passed in 87 seconds; the matrix passed in 54
seconds. Targeted ESLint passed with zero warnings. The isolated baseline
production build passed before serving it on port 4180. That preview was stopped
and port closure verified before handing the correction back for integration.

Native zoom was tested in installed headless Chrome 156 on Windows using the
documented `ZOOM_CHANNEL=chrome` setting. The focused runner arguments included
`--grep "200 percent" --repeat-each=10 --retries=0 --workers=2` and the light/dark
desktop projects. The CSS matrix additionally used the WebKit projects. These
are browser/emulated viewport checks, not physical-device testing.

Raw evidence is retained in the task's `work/final-zoom/`: the original CI log,
`animation-sampling.json`, `baseline-repeat-results.json`,
`corrected-repeat-results.json` and `viewport-results.json`. Browser attachments
include native zoom settings, factor/DPR measurements and settled drawer bounds.

The final integration acceptance document remains the source for the complete
combined-product gate and actual pushed-head CI status. A clean focused repeat
is not presented as a replacement for that final gate.
