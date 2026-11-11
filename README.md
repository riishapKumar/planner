# Planner

A Microsoft Planner–style project management app. React + Vite + Tailwind, with
drag-and-drop boards, Gantt and calendar views, recurring tasks, archive,
undo/redo, and per-plan / whole-workspace export-import. State is local-first
(persisted to `localStorage`); there is no backend.

The persisted shape, migration guarantees, and how damaged backups are repaired
are documented in [docs/data-schema.md](docs/data-schema.md).

Schedule's month/year heading opens the same date-picker controls used by task
dates: choose a year and month directly, or use the arrows and Today. Changing
the displayed month does not change task dates.

Gantt bars have separate start/due-date handles. Drag an edge to resize the
duration in whole days; drag the middle with a mouse to move both dates. Edge
handles also accept touch and Left/Right arrow keys (Shift adjusts a week).
The minimum duration is one day, including both endpoints. Escape cancels a
gesture, and a completed drag is one undoable edit. Due-only milestones can
still be moved; add a start date in the task editor to give one a duration.

## Development

```bash
npm install
npm run dev      # start the dev server (http://localhost:5173)
npm run build    # production build
npm run preview  # preview the production build
```

Use Node 24, matching CI. In a fresh Windows PowerShell where Node is not on
PATH, prepend `C:\Program Files\nodejs` to `$env:PATH`. Stop development and
preview servers before `npm ci` on Windows to avoid locked dependency files.

## Local data and supported behavior

One tab owns editing for the workspace on this origin through an exclusive Web
Lock. Additional tabs show an explicit read-only notice and can export a backup;
they refresh from saved data. A handoff must establish current saved content
before editing becomes available; the lock alone does not prove that a browser's
localStorage cache is current. Their workspace navigation and preferences remain
frozen too: this is an accepted Phase 0 trade-off. Separating personal UI state
from shared content belongs to the later SaaS architecture.

The audit's old head `eb6deb15` has confirmed P1 **AUD-COH-01**: Chromium can
grant the writer lock while returning the previous cached workspace. The
defect remains open and blocks merging draft
[PR #19](https://github.com/riishapKumar/planner/pull/19). No coherence correction
is delivered.
The storage wrapper stays `{version, state}`; canonical state and exported
backups remain schema 5. This branch is not ready for acceptance. See the
[reproduction and current gate](docs/phase0-audit.md#aud-coh-01--storage-cache-coherence).

Deploy over trusted HTTPS; localhost remains suitable for development. A phone
opening a computer's plain-HTTP LAN address does not receive the localhost
exception and stays read-only when Web Locks are unavailable. The
[secure-context guide](docs/secure-context.md) explains trusted-HTTPS phone
testing and device-side API checks. Editing requires working Web Locks.
Unsupported or denied coordination stays safely read-only. Close/reload every
pre-upgrade tab once when adopting this version: old code cannot participate in
the new ownership protocol. This requirement does not repair AUD-COH-01 between
current clients; no revised coherence protocol is delivered here.

If browser storage fails, a persistent warning offers **Export current
workspace**, including unsaved in-memory edits. Export before closing/reloading
the tab or terminating the browser. Unreadable stored bytes remain untouched
until explicit reset confirmation; raw export is available first. This remains
a local app with no server, synchronization, account or collaborative merge.

Schedule uses a date-grouped agenda below 768px and the existing month calendar
above it. Calendar overflow opens the complete day list. Gantt uses a compact,
collapsible task column on phones and one aligned scrolling timeline. Touch
scrolls; date changes use the existing editor. Desktop primary-mouse dragging
still reschedules, and cancelling a drag does not commit it. Task dates remain
local `yyyy-MM-dd` values. Schedule groups tasks by due date.

## Testing

The suite mixes pure unit tests (reducer, history, due-date grouping, plan
transfer) with React Testing Library integration tests that drive the real app
through critical flows (create/edit/archive/recurring/filter/undo).

```bash
npm run test       # watch mode (Vitest)
npm run test:run   # single run (used by CI)
```

Tests run in a `jsdom` environment configured in `vite.config.js`, with global
setup in `src/test/setup.js`.

## Browser regression tests

```bash
npx playwright install chromium webkit
npm run test:e2e          # focused Chromium suite, both themes and desktop/phone
npm run test:e2e:webkit   # WebKit acceptance
npm run test:e2e:all      # complete matrix
```

The runner builds and starts an isolated production preview on
`http://127.0.0.1:4173`, then stops it. Keep that port free. Each test has fresh
browser storage, fixed local time in February 2028, and deterministic schema-5
fixtures; it never uses the developer's real workspace. Worktrees have separate
`.vite` caches even when sharing dependencies. Browser errors fail tests unless
explicitly expected by a deliberately induced failure case.

The main journeys run at 1440px and emulated 390px widths in both themes.
Additional smoke checks cover 320/390/768/1440px and actual desktop browser 200%
zoom. This is browser/device emulation, not physical-phone testing. Real Tab
navigation and computed-colour checks complement unit/axe checks; they establish
only the tested surfaces, not universal accessibility compliance.

BFCache tests require the **full** Chromium browser, not the headless-shell
delegate, and require an actual cached-document restore. On this Windows host
the bundled full Chromium failed to spawn; installed Chrome passed. Set
`$env:BFCACHE_CHANNEL = 'chrome'` and `$env:ZOOM_CHANNEL = 'chrome'` before the
browser commands here. Linux CI uses
the bundled full Chromium. True browser-zoom checks use a disposable persistent
profile; they never change the user's browser profile/settings. Browser-specific
skips describe their reason; Chromium touch-pan and BFCache checks do not claim
equivalent WebKit or physical-device input coverage.

Failures retain screenshots and traces in `test-results/`, with a browsable
`playwright-report/` and machine-readable `test-results/results.json`.
Use `npx playwright show-report` or `npx playwright show-trace PATH` to inspect
them. Successful tests also attach computed contrast and lifecycle evidence to
the reports.

## CI

`.github/workflows/ci.yml` runs on pushes and pull requests for `main` and
`phase-0/**`, so stacked PR heads are checked too. It installs dependencies,
runs lint with zero warnings, builds, runs Vitest and the focused Chromium
browser suite, **including real BFCache and desktop browser-zoom tests**, and
uploads browser failure evidence. WebKit is currently run locally rather than
by this workflow. Each PR must be checked at its actual pushed SHA; none are
merged automatically.

The earlier exact-head [CI run 41273652870](https://github.com/riishapKumar/planner/actions/runs/41273652870)
finished successfully with **107 passed, one flaky, and eight skipped**: the
light-desktop 200% zoom case failed once before passing on retry. That is not a
clean first-attempt result. The final integration acceptance record tracks the
investigation and the replacement exact-head verification.

The [final Phase 0 integration record](docs/phase0-final-integration.md) records
preserved branches, focused-draft corrections, zoom measurements, verification
results and known limits. The [earlier acceptance record](docs/phase0-acceptance.md)
is superseded history. The [dependency review](docs/phase0-dependencies.md) records
the historical findings and current upstream resolution of DEP-02. The
[follow-up ledger](docs/phase0-followups.md) separates accepted product decisions
from unconfirmed UX concerns.

Phase 0 was approved and merged through [PR #17](https://github.com/riishapKumar/planner/pull/17)
and verified at main `adcdb902`. The [2026-11-10 bug audit](docs/phase0-audit.md)
records the subsequent import/export, calendar, keyboard, touch and view fixes,
their actual gates, and remaining limits. Both fresh dependency audits now
report zero findings following the upstream range correction. Existing
branches/worktrees and in-progress feature
work are preserved; audit corrections require their own review.

At old audit head `eb6deb15`, the
[push CI run 42962526439](https://github.com/riishapKumar/planner/actions/runs/42962526439)
failed the light-phone Chromium BFCache case on both attempts. The
[PR CI run 42962560250](https://github.com/riishapKumar/planner/actions/runs/42962560250)
succeeded with a dark-desktop Chromium BFCache retry/flaky result. A subsequent
instrumented reproduction confirmed the storage-cache race; those outcomes do
not establish readiness. Local checks of tested source `eb6deb15` passed
946 unit tests, Chromium 274 with 22 skips, and WebKit 248 with 48 skips; the
open storage blocker remains despite those passes.
