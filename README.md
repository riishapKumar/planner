# Planner

A Microsoft Planner–style project management app. React + Vite + Tailwind, with
drag-and-drop boards, Gantt and calendar views, recurring tasks, archive,
undo/redo, and per-plan / whole-workspace export-import. State is local-first
(canonical data in IndexedDB); there is no backend.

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

One tab edits this local workspace. Additional tabs are read-only, with status
and export available; their navigation/preferences remain frozen for Phase 0.
A native Web Lock serializes ownership, and a durable IndexedDB writer-session
record verifies the handoff before a waiting tab can edit. The browser's
localStorage cache alone cannot establish that the latest save was loaded.

During editing, asynchronous IndexedDB checkpoints include focused title/description
and queued actions. After an ordinary renderer crash, the next owner automatically
restores its newest validated acknowledged checkpoint or saved head in the same
transaction that claims ownership. Hidden/pagehide/unmount capture attempts an
optional synchronous exit bridge, stops unfinished database work and closes the
connection before releasing ownership; it starts no new IndexedDB save during
release. Returning visible reacquires ownership. A stale localStorage cache cannot replace acknowledged
IndexedDB content. Unreadable records still require explicit recovery/reset.

Earlier copies are grouped separately from the current workspace and can be
exported or dismissed; durable dismissal survives reload. Recovery history is
bounded and oldest excess copies are automatically pruned. Export important
copies rather than treating this history as an unlimited backup. An optional
exit-bridge quota failure alone does not report that IndexedDB saves failed.
Failed IndexedDB writes do show a warning: export current work before closing.
Input not yet acknowledged by a checkpoint/save can be lost on hide, navigation,
close or a crash if no usable exit bridge exists. See [the persistence contract](docs/phase1-persistence.md)
for retention and lifecycle limits.

**Upgrade:** close older Planner tabs and reload them before using this version.
Legacy `planner_v1` bytes are preserved and archived during migration; they never
replace the canonical repository afterward. The current backup schema is **6**;
v1–v5 workspace/plan files migrate forward. Older readers do not understand the
new recurring-occurrence marker. See [the data contract](docs/data-schema.md)
and [recurrence behavior](docs/phase1-recurrence-contract.md).

Completing a recurring occurrence processes its repeat once. Reopening and
completing it again does not create another successor. Undo reverses the original
completion and generation together; explicit Duplicate task starts an independent
occurrence. Old already-reopened tasks have no recoverable history marker, so the
migration documents that ambiguity rather than guessing or deleting duplicates.

Deploy over trusted HTTPS; localhost supports development. Plain-HTTP LAN phone
access is not a secure context and remains read-only without working Web Locks.
Secure token generation also works when plain HTTP lacks `crypto.randomUUID`,
so this view and readable exports remain reachable.
The [secure-context guide](docs/secure-context.md) explains trusted-HTTPS and
physical-device checks. Missing/denied coordination or transactional storage
fails closed; available memory or readable raw data can still be exported. An inaccessible database may require restored access before its bytes can be exported. The app never substitutes examples or silently falls back to a stale save.

This remains one browser profile/origin's local data. Clearing site data removes
it; unsaved memory cannot survive tab/process destruction. Successful journals
and recovery archives persist in browser storage, but failed writes are not a
saved backup. The [Phase 1 shared-workspace boundary](docs/phase1-shared-workspace.md)
defines the next implementation's team roles, invitations, revisions, conflicts,
personal UI separation and migration. Current readiness work adds no backend.

Schedule uses a date-grouped agenda below 768px and the existing month calendar
above it. Calendar overflow opens the complete day list. Gantt uses a compact,
collapsible task column on phones and one aligned scrolling timeline. Touch
scrolls; date changes use the existing editor or explicit resize handles.
Desktop primary-mouse dragging still reschedules, and cancelling does not commit.
Task dates remain local `yyyy-MM-dd`; Schedule groups by due date.

## Testing

The suite mixes pure unit tests (reducer, history, due-date grouping, plan
transfer) with React Testing Library integration tests that drive the real app
through critical flows (create/edit/archive/recurring/filter/undo).

```bash
npm run test       # watch mode (Vitest)
npm run test:run   # single run (used by CI)
```

Tests run in a `jsdom` environment configured in `vite.config.js`, with global
setup in `src/test/setup.js`. Repository tests use pinned development-only
`fake-indexeddb`, actual asynchronous transactions and fresh per-test databases;
rendered tests wait for durable edit permission.

## Browser regression tests

```bash
npx playwright install chromium webkit
npm run test:e2e          # focused Chromium suite, both themes and desktop/phone
npm run test:e2e:webkit   # WebKit acceptance
npm run test:e2e:all      # complete matrix
```

The runner builds and starts an isolated production preview on
`http://127.0.0.1:4173`, then stops it. Keep that port free. Each test has fresh
browser storage, fixed local time in February 2028, and deliberate legacy schema-5 fixtures that migrate into schema 6; it never uses the developer's real workspace. Worktrees have separate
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
`phase-0/**`. The existing `build-and-test` job installs dependencies, runs
zero-warning lint, build, Vitest and Chromium, including real BFCache/native zoom.
An independent `webkit-acceptance` job runs the full WebKit matrix. Both upload
browser evidence even on failures. Inspect actual attempts at the published
SHA; a retry pass does not erase its first failure. PRs are not merged automatically.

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

Historical audit evidence (before the current persistence correction): at `eb6deb15`, the
[push CI run 42962526439](https://github.com/riishapKumar/planner/actions/runs/42962526439)
failed the light-phone Chromium BFCache case on both attempts. The
[PR CI run 42962560250](https://github.com/riishapKumar/planner/actions/runs/42962560250)
succeeded with a dark-desktop Chromium BFCache retry/flaky result. A subsequent
instrumented reproduction confirmed the storage-cache race; those outcomes do
not establish readiness. Local checks of tested source `eb6deb15` passed
946 unit tests, Chromium 274 with 22 skips, and WebKit 248 with 48 skips; the
those historical passes did not resolve the storage blocker. The new candidate uses the durable handoff and schema-6 contracts above; [current entry gates](docs/phase0-readiness.md) own its verification, review and merged-main requirements.
