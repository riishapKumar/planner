# Phase 0 acceptance record — superseded history

**SUPERSEDED by the [final integration record](phase0-final-integration.md).**
This document preserves evidence from the earlier stack through `0a2e24e`; it is
not the current release gate or a Phase 0 completion claim. Focused title and
description draft loss was subsequently confirmed at that head in Chromium and
WebKit, invalidating the earlier no-known-data-loss conclusion. Historical local
passes also must not be confused with that head's CI, which contained a zoom
failure followed by a retry pass.

Current corrections, final counts, actual pushed-head CI, and the readiness
decision belong to the final integration record. Review, explicit merge
approval, the integration merge, and verification of the resulting main baseline
are still required. No general accessibility compliance or physical-device
testing is asserted here.

## Scope and estimate

Complete remaining Phase 0 frontend work only: accept existing contrast work,
mobile Schedule and Gantt, single-writer local persistence and recovery, and
deterministic browser regression coverage. Authentication, backend, billing,
tenancy and shared editing are excluded. Preserve the architecture and desktop
appearance except for documented defects. Planning estimate: approximately ten
working days including browser acceptance, review and corrections. No scope
increase identified at baseline. Audit remediation adds one separately reviewable
dependency PR, F (Vite 5 to supported security-backport Vite 6); product scope and
the planning estimate remain unchanged. A final small A2 contrast PR corrects
the measured unselected-swatch boundary defect. Tests and CI were introduced with A so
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

## Historical branch and review dependencies

No PR will be merged automatically. The earlier review stack used this order;
these PRs remain review records for the final integration PR into main:

1. A: contrast acceptance and any reproduced corrections, based on PR #8 and
   including the documentation refresh. Browser test harness begins here so
   subsequent behavior changes can carry runnable browser tests.
2. B: mobile Schedule and calendar overflow, based on A.
3. C: responsive Gantt, based on B.
4. D: storage ownership and recovery, based on C.
5. E: browser CI integration, final acceptance and handoff, based on D.
6. F: the isolated Vite security-backport migration, based on E. No Vite 8,
   React, Tailwind or ESLint major migration is included.
7. A2: final swatch-boundary contrast correction, based on F; kept separate from
   the toolchain migration after the last computed-control sweep reproduced it.

Implementation agents use separate worktrees/temporary branches. Their reviewed
commits are applied to this stack; temporary branches are not PR dependencies.
Every PR record must include starting/final SHA, reproduced defects, changes,
tests, browser/theme/viewport evidence, persistence implications, limitations,
and CI status for the actual pushed SHA.

## Acceptance ledger

| Area | Initial evidence | Result |
| --- | --- | --- |
| Existing 0C.1 contrast | Corrections present at original SHA; no duplicate implementation | Tested rendered foreground/background/ancestor opacity and actual Tab; extra Gantt progress defect fixed in C; unselected-swatch boundary fixed in A2 |
| Schedule phone layout | Seven narrow calendar columns; overflow was plain text | Agenda below 768px, complete date list, local month/leap boundaries, full titles, priority/completion, nested Escape and focus return pass |
| Gantt phone/input behavior | Fixed 240px column, independent vertical scrollers; pointer-only bars | Compact/collapsible column, structurally aligned scrolling, native keyboard activation, mouse drag/cancel and editor date changes pass; real Chromium touch pan does not reschedule |
| Stale-tab persistence | Reproduced in Chromium 156.0.8078.4, same context: A saved a new title; B theme change and B navigation each restored the old title | Exclusive Web Lock; waiting tab cannot edit/flush; takeover reloads newest saved content; actual BFCache restoration and failed-release export pass |
| Storage failure recovery | Unguarded reminder startup; reset discarded data without confirmation | Denied startup does not crash; persistent save alert/current-memory export, raw export/confirmed reset, fail-closed API fallback and guarded recovery pass |
| Browser regression suite | No Playwright dependency/configuration at baseline | Chromium/WebKit deterministic production-preview journeys; real Tab, controlled LA clock, isolated/shared-context tests, screenshots/traces and JSON report |
| 320px header | Search minimum pushed More options right edge to 344px | Search can shrink below sm; all actions remain inside 320px; desktop minimum unchanged |

## Historical dependency audit

Fresh isolated `npm ci` succeeded before starting a development server. Initial
full audit reports 21 affected package entries (12 moderate, 9 high), production
audit zero. Compatible targeted updates (Vitest 4.1.12, PostCSS 8.5.32 and the
listed transitive patches) reduce the full audit to 9 entries: Vite/esbuild plus
seven inherited moderate minimatch entries. No force fix or incompatible
transitive override was applied. F remediates Vite/esbuild separately. DEP-02
tracks the remaining minimatch applicability/range investigation; see
[dependency review](phase0-dependencies.md). Final production audit is zero; full
audit is seven moderate entries from that one advisory, zero high/critical.

## Historical local acceptance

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
measured numbers. The final swatch sweep reproduced a 1.835:1 yellow-button
boundary with a transparent border. A2 adds neutral outlines to every unselected
choice; twelve palette edges in all eight browser/theme/width projects now
measure at least 4.626:1 light / 5.782:1 dark, with checked state and actual Tab
focus also tested. See [swatch correction](phase0-swatch-boundaries.md).
Swatch fills convey colour information; neutral outlines identify the controls,
and checkmarks/pressed state identify selection. Priority dots and progress
accents are redundant to visible text/status.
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

## Historical release verification and handoff

All development/preview servers were stopped before the final Windows `npm ci`.
Vite 6.4.5 is deduplicated across React plugin 4.7.0 and Vitest 4.1.12; PostCSS
8.5.32 and esbuild 0.25.12 are installed. React 18, Tailwind 3 and ESLint 9 retain
their major lines. A copied-source dev smoke verified React Fast Refresh and
CSS HMR with zero document reloads and preserved drafts/committed edits.

The table below records earlier local checks, not final-integration verification
or a clean CI result for `0a2e24e`.

| Historical gate | Recorded result before final integration |
| --- | --- |
| `npm ci` | Passed, with servers stopped |
| `npm run lint` | Passed, zero warnings |
| `npm run build` | Passed |
| `npm run test:run` | 843 passed / 39 files |
| Local `npm run test:e2e` | A2 local run: 108 passed / 8 justified skips; no unexpected failures or retries reported in that local run |
| Local `npm run test:e2e:webkit` | A2 local run: 96 passed / 20 justified skips; no unexpected failures or retries reported in that local run |
| CI run `41273652870` at `0a2e24e` | 107 passed / 1 flaky / 8 skipped; light-desktop 200% zoom failed once and passed on retry |
| `npm audit --omit=dev` | Zero findings |
| Full `npm audit` | 7 moderate entries from one tracked minimatch advisory, no high/critical; nonzero exit reported honestly |

The workflow already ran Chromium BFCache and true desktop browser-zoom tests;
WebKit was run locally. [CI run 41273652870](https://github.com/riishapKumar/planner/actions/runs/41273652870)
reported a task-drawer right edge of 1296 against the allowed maximum of 721 in
the light-desktop 200% zoom case. Its eventual successful conclusion does not
erase the failed attempt. Investigation, correction, repeat-test results, and
replacement exact-head CI belong to the final integration record; the prior
108-case local pass did not explain this CI failure.

Review stack: [A #10](https://github.com/riishapKumar/planner/pull/10) →
[B #11](https://github.com/riishapKumar/planner/pull/11) →
[C #12](https://github.com/riishapKumar/planner/pull/12) →
[D #13](https://github.com/riishapKumar/planner/pull/13) →
[E #14](https://github.com/riishapKumar/planner/pull/14) →
[F #15](https://github.com/riishapKumar/planner/pull/15) → the final
`phase-0/swatch-boundaries` A2 PR. Each PR body records its actual starting/final
SHA and CI check URL. A–E have verified green exact-head checks; later checks are
reported at their actual head in the final PR bodies rather than inferred from
an earlier green commit. Existing #8 and the documentation #9 remain unmerged.

The earlier combined implementation remains in `../planner-phase0` on
`phase-0/swatch-boundaries`; the final corrections use the isolated
`../planner-final-integration` worktree. Existing branches/worktrees and review
records are preserved. Schema remained **5** throughout the earlier stack.

The former conclusion that no known data-loss blocker remained is withdrawn.
At `0a2e24e`, changing title or Description while keeping focus in the editor,
waiting beyond the save debounce, then reloading restored the previous text in
both Chromium and WebKit. The lifecycle flush only included reducer-committed
state, not those local drafts. This reproduction established a blocker requiring
correction and new browser regressions, even though the earlier suite passed. The
[final integration record](phase0-final-integration.md) owns its correction and
acceptance evidence; this historical document supplies no fabricated final
counts or early approval.

Recommendation: begin Phase 1 only from the verified main baseline after the
final integration PR has been reviewed, explicitly approved for merge, merged,
and checked on main. Phase 0 is not yet declared complete here. Retain the
browser/storage limits, [tracked follow-ups](phase0-followups.md), and open
DEP-02. No authentication, backend, billing, tenancy, or shared cloud editing
has been implemented or started by this work.
