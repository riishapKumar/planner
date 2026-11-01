# Phase 0 acceptance record

Status: frontend implementation accepted locally; final dependency/CI gates in progress. This document records evidence;
it does not assert general accessibility compliance or physical-device testing.

## Scope and estimate

Complete remaining Phase 0 frontend work only: accept existing contrast work,
mobile Schedule and Gantt, single-writer local persistence and recovery, and
deterministic browser regression coverage. Authentication, backend, billing,
tenancy and shared editing are excluded. Preserve the architecture and desktop
appearance except for documented defects. Planning estimate: approximately ten
working days including browser acceptance, review and corrections. No scope
increase identified at baseline. Audit remediation adds one separately reviewable
dependency PR, F (Vite 5 to supported security-backport Vite 6); product scope and
the planning estimate remain unchanged. Tests and CI were introduced with A so
each subsequent behavior increment has browser coverage rather than waiting for E.

## Verified starting point (2026-10-31, America/Los_Angeles)

- Original checkout: `phase-0/contrast-system`, clean, full SHA
  `44a68e10a82d06904930521a2dca71152bbfb1ab`.
- `origin/main`: `7d31fa3`; Phase 0A/0B remain accepted unless a specific
  regression is reproduced.
- Documentation: `docs/refresh-agent-context` at `89c78d7`. It was present as a
  branch, not the actual checkout stated in the handoff brief.
- PR #8: open, head `44a68e10a82d06904930521a2dca71152bbfb1ab`, existing
  `build-and-test` check SUCCESS, verified through GitHub CLI after fetching.
- Baseline checks: 35 Vitest files / 803 tests passed; ESLint zero warnings;
  production build passed (438.56 kB JS before gzip). These are the checks from
  the initial inspection of the exact original SHA, before implementation.
- Isolated integration worktree: `../planner-phase0`. The original checkout is
  left intact. Combined base `fe8e241557a10f9a502e15d44d0437bdcd741216` merges
  the documentation branch into the contrast branch, preserving both histories.

## Branch and review dependencies

No PR will be merged automatically. Stack changes in this order:

1. A: contrast acceptance and any reproduced corrections, based on PR #8 and
   including the documentation refresh. Browser test harness begins here so
   subsequent behavior changes can carry runnable browser tests.
2. B: mobile Schedule and calendar overflow, based on A.
3. C: responsive Gantt, based on B.
4. D: storage ownership and recovery, based on C.
5. E: browser CI integration, final acceptance and handoff, based on D.
6. F: the isolated Vite security-backport migration, based on E. No Vite 8,
   React, Tailwind or ESLint major migration is included.

Implementation agents use separate worktrees/temporary branches. Their reviewed
commits are applied to this stack; temporary branches are not PR dependencies.
Every PR record must include starting/final SHA, reproduced defects, changes,
tests, browser/theme/viewport evidence, persistence implications, limitations,
and CI status for the actual pushed SHA.

## Acceptance ledger

| Area | Initial evidence | Result |
| --- | --- | --- |
| Existing 0C.1 contrast | Corrections present at original SHA; no duplicate implementation | Tested rendered foreground/background/ancestor opacity and actual Tab; extra Gantt progress defect fixed in C |
| Schedule phone layout | Seven narrow calendar columns; overflow was plain text | Agenda below 768px, complete date list, local month/leap boundaries, full titles, priority/completion, nested Escape and focus return pass |
| Gantt phone/input behavior | Fixed 240px column, independent vertical scrollers; pointer-only bars | Compact/collapsible column, structurally aligned scrolling, native keyboard activation, mouse drag/cancel and editor date changes pass; real Chromium touch pan does not reschedule |
| Stale-tab persistence | Reproduced in Chromium 156.0.8078.4, same context: A saved a new title; B theme change and B navigation each restored the old title | Exclusive Web Lock; waiting tab cannot edit/flush; takeover reloads newest saved content; actual BFCache restoration and failed-release export pass |
| Storage failure recovery | Unguarded reminder startup; reset discarded data without confirmation | Denied startup does not crash; persistent save alert/current-memory export, raw export/confirmed reset, fail-closed API fallback and guarded recovery pass |
| Browser regression suite | No Playwright dependency/configuration at baseline | Chromium/WebKit deterministic production-preview journeys; real Tab, controlled LA clock, isolated/shared-context tests, screenshots/traces and JSON report |
| 320px header | Search minimum pushed More options right edge to 344px | Search can shrink below sm; all actions remain inside 320px; desktop minimum unchanged |

## Dependency audit

Fresh isolated `npm ci` succeeded before starting a development server. Initial
full audit reports 21 affected package entries (12 moderate, 9 high), production
audit zero. Compatible targeted updates (Vitest 4.1.12, PostCSS 8.5.32 and the
listed transitive patches) reduce the full audit to 9 entries: Vite/esbuild plus
seven inherited moderate minimatch entries. No force fix or incompatible
transitive override was applied. F addresses Vite/esbuild separately. DEP-02
tracks the remaining minimatch applicability/range investigation; see
[dependency review](phase0-dependencies.md). Final audit results follow in F.

## Final acceptance

The full integrated Chromium run before final dependency changes passed **82
checks with six explicit input-mode skips**. The final added cross-view-filter
and viewport/zoom cases are included in the release gate. WebKit's initial run
found harness readiness races: inert does not set a button's disabled property;
the fixture now waits for actual ownership and the initialized plan input before
typing. The targeted 32-case WebKit rerun passed 30, with two deliberate phone
overflow skips. Unexpected browser errors remain failures, never blanket-ignored.

Both themes are checked at desktop 1440px and emulated phone 390px. An additional
32-case matrix covers 320/390/768/1440px in Chromium/WebKit and both pointer
contexts/themes, exercising Board, Schedule and Gantt. Actual desktop Chrome
200% zoom passes in both themes: native Settings selects 200%, API reads factor
2, innerWidth changes 1440 to 720 and DPR 1 to 2, while visualViewport.scale and
CSS zoom remain 1. A disposable persistent profile is restored/closed afterward.
See [viewport evidence](phase0-viewports.md) and [real BFCache evidence](phase0-bfcache.md).

The contrast sweep covers completed Board titles/labels, task actions and
available-label controls, checklist/note actions revealed by Tab, label/member/
priority panels, DatePicker, confirmation modal, toast text/dismissal,
search-clear controls, custom/malformed colours and the real conditional meeting
Join default/hover. Text must reach 4.5:1, functional icon controls 3:1; computed
colours and alpha/ancestor opacity are measured. Gantt also measures its sibling
progress layer: former light/dark extremes were 3.872/3.222:1, corrected default
6.616/5.650 and hover 5.332/5.137. Calendar/agenda completed states and Gantt
activation are checked in their browser journeys. Report attachments retain
measured numbers. Swatch colour fills, priority dots and progress accents are
redundant to text/status; their colour alone is not the functional indicator.
Decorative icons paired with a text label and disabled controls are exempt by
function; enabled icon-only actions and swatch selection/focus indicators are
not exempt. This is a bounded sweep, not general accessibility certification.

Known limits: no physical-phone testing; WebKit phone touch panning is not
represented by Chromium CDP input; BFCache/Chrome Settings probes are Chromium
specific. On this Windows host use installed Chrome for those full-browser
probes because bundled full Chromium failed to spawn (headless-shell works for
ordinary tests but cannot prove BFCache). Unsupported Web Locks are read-only.
Older pre-protocol tabs must be closed/reloaded. Unsaved memory still needs
export before browser/process termination; there is no collaborative merge.

Final post-install command results, exact pushed SHAs and CI status are recorded
in the PR bodies and the concluding F verification below. Phase 1 recommendation
remains pending those gates; no authentication/backend implementation has begun.
