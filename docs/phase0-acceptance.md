# Phase 0 acceptance record

Status: implementation and acceptance in progress. This document records evidence;
it does not assert general accessibility compliance or physical-device testing.

## Scope and estimate

Complete remaining Phase 0 frontend work only: accept existing contrast work,
mobile Schedule and Gantt, single-writer local persistence and recovery, and
deterministic browser regression coverage. Authentication, backend, billing,
tenancy and shared editing are excluded. Preserve the architecture and desktop
appearance except for documented defects. Planning estimate: approximately ten
working days including browser acceptance, review and corrections. No scope
increase identified at baseline; report changes here as they arise.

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

Implementation agents use separate worktrees/temporary branches. Their reviewed
commits are applied to this stack; temporary branches are not PR dependencies.
Every PR record must include starting/final SHA, reproduced defects, changes,
tests, browser/theme/viewport evidence, persistence implications, limitations,
and CI status for the actual pushed SHA.

## Acceptance ledger

| Area | Initial evidence | Result |
| --- | --- | --- |
| Existing 0C.1 contrast | Corrections present at original SHA; browser sweep pending | Pending |
| Schedule phone layout | Seven-column calendar at all widths; overflow is plain text | In progress |
| Gantt phone/input behavior | Fixed 240px column, independent vertical scrollers; pointer-only bar activation | In progress |
| Stale-tab persistence | Reproduced in Chromium 156.0.8078.4, same context: A saved a new title; B theme change and B navigation each restored the old title | In progress |
| Storage failure recovery | Reminder startup reads storage without a guard; error reset removes data without backup/confirmation | In progress |
| Browser regression suite | No Playwright dependency/configuration at baseline | In progress |

## Dependency audit

Fresh isolated `npm ci` succeeded before starting a development server. Initial
full audit reports 21 findings (12 moderate, 9 high). Classification, targeted
fixes and final production/full audits are pending. Major toolchain migrations
must remain separately reviewable; do not apply `audit fix --force`.

## Final acceptance

Pending. Record Chromium and WebKit versions, emulated viewports/themes,
keyboard/contrast measurements, Windows install checks, full command results,
remaining limitations and evidence-backed Phase 1 recommendation here.
