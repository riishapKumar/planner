# Phase 0 — viewport and browser zoom acceptance

## Results

The focused production-browser run passed **34 cases**, with six explicit skips
for combinations that do not perform the desktop Chromium settings probe.

| Coverage | Cases passed |
| --- | ---: |
| 320, 390, 768, and 1440 CSS-pixel widths; Chromium and WebKit; light and dark themes; desktop and emulated-phone pointer contexts | 32 |
| Actual desktop browser zoom at 200%; full Chrome; light and dark themes | 2 |

Each width case sets a 1000 CSS-pixel viewport height and exercises Board,
Schedule, and Gantt. Checks cover visible, clickable header actions, absence of
document-level horizontal overflow, opening and closing the existing task
editor, the Schedule agenda/calendar breakpoint, a scrollable Gantt timeline,
zoom selection, task-column collapse, and bucket collapse/expand. The browser
error guard found no unexpected application errors. ESLint passes with zero
warnings for `e2e/viewport.spec.js`.

The accepted production build fingerprint is JavaScript `index-CxzWu1H7.js` and
CSS `index-D_TZBjsI.css`, supplied from the integrated Phase 0 worktree. Final
commit and CI provenance belongs to the stacked Phase 0 acceptance record.
Device emulation does not establish physical-phone behavior.

## Reproduced 320px defect

Before the narrow-header correction, the More options button's right edge was
**344px** in a **320px** viewport. The app's outer clipping hid part of that
control even though the document itself did not develop horizontal overflow.
The new test therefore checks control geometry and real pointer activation as
well as document width.

The correction lets search shrink below 640px (`min-w-0`) and retains the prior
8rem minimum from the existing `sm` breakpoint upward. After rebuilding, all
320px Chromium/WebKit cases in both themes pass. The browser test increment does
not itself change application source or persistence.

## Actual browser zoom, not layout emulation

The zoom probe launches a full Chrome browser with an automatically generated,
temporary persistent profile. It opens `chrome://settings/appearance` and selects
**200%** in the native Page zoom combobox. It then reads the browser's own
`settingsPrivate.getDefaultZoom` value. Chromium defines this API as the default
page zoom factor in its [settings API source](https://chromium.googlesource.com/chromium/src/+/main/chrome/common/extensions/api/settings_private.idl).
No personal browser profile is opened. The original setting is restored and the
temporary context closed in `finally`.

The successful desktop runs measured:

| Evidence | At 100% | At 200% |
| --- | ---: | ---: |
| Native Settings selection / default zoom factor | 1 | 2, with “200%” selected |
| Application `innerWidth` | 1440 CSS px | 720 CSS px |
| Application `devicePixelRatio` | 1 | 2 |
| Application `visualViewport.scale` | 1 | 1 |
| Root computed CSS `zoom` | 1 | 1 |

The test changes browser zoom through Chrome Settings. It does not simulate that
change with CSS `zoom`, a different device scale factor, viewport resizing, or
CDP page scale. At the resulting 720 CSS-pixel layout, Board, Schedule, Gantt,
their controls, and the existing task editor pass the same interaction checks.
Schedule correctly chooses its responsive agenda presentation.

The Playwright report attaches the selected native Settings control, JSON metrics
and actual browser version, and application screenshots of all three views at
200% in both themes. Those six application screenshots were visually inspected.

The local run used installed Chrome 156 in headless mode via
`ZOOM_CHANNEL=chrome`. The default test channel is full bundled `chromium`; the
Windows bundled-executable launch limitation is described in
[the BFCache acceptance note](phase0-bfcache.md). True browser zoom is explicitly
skipped for WebKit and phone projects; their width smoke cases still run. No
WebKit browser-zoom or physical-device result is claimed.

Focused Windows command, using the normal production-build/preview harness:

```powershell
$env:ZOOM_CHANNEL = 'chrome'
node node_modules/@playwright/test/cli.js test e2e/viewport.spec.js --project=chromium-* --project=webkit-* --workers=2
```

This bounded sweep protects the listed workflows and layouts. It does not
establish universal accessibility compliance or exhaustive device coverage.
