# Phase 0 final integration acceptance

> Historical note — 2026-11-10: this preserves PR #17's original preparation and
> verification record; that PR was later approved, merged and verified at main
> `adcdb902`. Its stale-tab/BFCache passes did not cover the Chromium storage-cache
> race subsequently confirmed at `eb6deb15`. AUD-COH-01 remains P1 OPEN and
> blocks merging draft PR #19, with no coherence fix delivered; the
> [current audit](phase0-audit.md) owns the evidence and gate. The actual wrapper
> stays `{version, state}` and canonical/export schema remains 5.

Original pre-merge gate (historical): prepare one reviewed integration PR into `main`. **Phase 0 is not
complete.** Explicit approval of the final head, a merge commit, and clean
verification of the resulting main commit are still required. Phase 1 has not
started. The [earlier acceptance record](phase0-acceptance.md) is preserved as
superseded history, not evidence that the focused-editor blocker was absent.

## Preserved baseline and scope

Fetched origin and inspected branch heads, PRs, worktrees, tracked and untracked
status. `origin/main` remains `7d31fa310e7caf699aac297d4545d1394f7be02f`.
The complete starting stack is `0a2e24e5cfc6389d6a9303715f8def33a5df4e94`.
The isolated `planner-final-integration` worktree uses
`phase-0/final-integration`. A normal merge of current main reported already up
to date; main is an ancestor of this branch.

Every intended recorded head below is an ancestor of the integration branch;
this was checked by commit ancestry, not matching titles. Existing PRs remain
open review records. Only their confusing phase labels were updated.

| Review PR | Recorded head included |
| --- | --- |
| [#8](https://github.com/riishapKumar/planner/pull/8) | `44a68e10a82d06904930521a2dca71152bbfb1ab` |
| [#9](https://github.com/riishapKumar/planner/pull/9) | `89c78d7cc6862e69a8196177520a06d7031e30ab` |
| [#10](https://github.com/riishapKumar/planner/pull/10) | `5cb56c2ee0e295c14129088aa136075a35b6f02b` |
| [#11](https://github.com/riishapKumar/planner/pull/11) | `119f7cb5a0e9ccc379645c07178388987c5b453b` |
| [#12](https://github.com/riishapKumar/planner/pull/12) | `6e051ed5a17ba5c76c86c0d27d58c79bba7ef401` |
| [#13](https://github.com/riishapKumar/planner/pull/13) | `1e66e8ebf2029bdd251b05fd889e3a7453d5f8c3` |
| [#14](https://github.com/riishapKumar/planner/pull/14) | `ae4c7fe0656dabb59b0bafb7d7b6d0bf2e5aab87` |
| [#15](https://github.com/riishapKumar/planner/pull/15) | `f372556cac2e40c0e139406e525ee0ff41303465` |
| [#16](https://github.com/riishapKumar/planner/pull/16) | `0a2e24e5cfc6389d6a9303715f8def33a5df4e94` |

The original `planner` checkout remains on `phase-0/contrast-system` at
`44a68e1`; `planner-phase0` remains on `phase-0/swatch-boundaries` at `0a2e24e`.
Existing agent worktrees and their untracked fixture/config/report files were
preserved. No existing branch history was rewritten, PR closed, branch deleted,
or worktree removed. A separate Claude-owned localhost development process was
left untouched; integration previews were stopped before this worktree's
Windows `npm ci`.

The delivered stack retains the contrast system, mobile Schedule/calendar
overflow, responsive Gantt and input handling, exclusive storage ownership,
recovery/import/export, and targeted Vite 6 security backport. No backend,
authentication, billing, tenancy or shared cloud editing was added.

## Confirmed draft loss and correction

Failing real-browser tests were committed **before** the product fix in
`35ac9d4` and extended in `246bda5`. At `0a2e24e`, all four title/description
reload cases in Chromium/WebKit desktop light failed after 650 ms focused
editing, beyond the 300 ms save debounce. Four immediate navigation/back cases
also failed. Screenshots, traces and JSON were retained separately from final
passing reports. The old lifecycle flush only saw reducer-committed state.

The correction in `2323635` stages title/description synchronously in a
provider-held overlay. Owned debounce saves and lifecycle flushes materialize a
canonical snapshot with the focused text before releasing the live lock. This
does not depend on a React dispatch completing during pagehide. Blur, Enter in
the title field, Escape and drawer close commit grouped undo entries; Enter in
Description inserts a newline. Acknowledged overlays are
cleared. Undo/redo, import, deletion and ownership epochs invalidate stale text.
Toolbar, save-warning and emergency exports use the draft-aware snapshot.

Real BFCache tests require the same document identity and `pageshow.persisted`,
then let a second tab save newer content. The original tab must load that
content and offer its old draft as a separate export while still read-only.
Review found and reproduced two additional gaps before their fixes: a successful
release candidate was hidden until ownership acquisition, and denied reader
storage could leave that candidate hidden. `40dc147` and `299379a` expose copies
on read-only refresh/restoration, conservatively preserving them when storage
cannot be read or validated. Reader paths never write or replay the old draft.
Failing browser regressions preceded both follow-up fixes.

The editor exposes a persistent save-failure warning with a reachable export
containing focused title and description. A measured phone-width cached drawer
also painted over the ownership banner; ownership loss now closes it after
synchronous capture so status/recovery stay readable. That observed obstruction
is distinct from the unconfirmed banner-flash concern.

Schema stays **5**. Only existing canonical task fields are saved; no journal or
draft metadata is persisted. Conflict/recovery copies live in tab memory and
must be exported before real reload, tab close or browser/process termination.
This is not durable failed-save recovery or collaborative merging. See
[draft implementation and evidence](phase0-drafts.md) and
[schema contract](data-schema.md).

## Zoom cause, readiness correction and retry history

[CI run 41273652870](https://github.com/riishapKumar/planner/actions/runs/41273652870)
actually ran Chromium BFCache and native desktop zoom. Its summary was **107
passed, one flaky, eight skipped**. The light-desktop zoom test first measured
right edge 1296 against maximum 721, then passed on retry. The old `if: failure()`
artifact step skipped the retried-success evidence; the historical frame itself
is unavailable.

Installed Chrome reproduced the exact geometry in the pending initial frame of
the 576px drawer's slide-in animation: a 720px zoomed viewport plus 576px
translation yields 1296. All 36 sampled mounts settled at right edge 720. Even
reduced motion exposes the pending keyframe. This supports an animation-readiness
race; no settled overflow was observed. The unavailable historical trace limits
certainty about that individual CI frame.

`0b5799a` waits for no pending/running opening animation, identity transform and
matching geometry across consecutive animation frames before the unchanged
containment assertions. It adds no arbitrary sleep, retry increase, wider bound
or skip. A persistently overflowing drawer still fails. Native 200% zoom retains
factor/DPR/viewport assertions and exercises all three views in both motion
preferences. Corrected repeats passed **20/20 first attempt**, retries zero,
covering 120 drawer opens; the Chromium/WebKit viewport matrix passed **32/32**.
The unchanged test also passed 20 separate uninstrumented repetitions; that
does not erase the reproduced race or historical flake. See
[full zoom investigation](phase0-zoom-investigation.md).

CI now uploads browser reports/results even after a successful retry. Its
existing retry allowance remains one. The actual final-head CI attempt counts
must be read from the report, not inferred from green job status.

## Final verification

Integration preview/test servers were stopped before fresh `npm ci`. The local
full-browser probes use `BFCACHE_CHANNEL=chrome` and `ZOOM_CHANNEL=chrome` on
Windows. Ordinary Chromium/WebKit tests use the configured isolated production
preview, both themes, desktop 1440px and emulated phone 390px. Browser errors
remain test failures unless a test explicitly induces that particular error.

| Gate | Combined integration result |
| --- | --- |
| `npm ci` | Passed; 434 packages installed |
| `npm run lint` | Passed, zero warnings |
| `npm run build` | Passed, Vite 6.4.5 |
| `npm run test:run` | 862 passed / 41 files |
| `npm run test:e2e` | 144 passed / 8 justified skips; zero failures, flaky results or retries |
| `npm run test:e2e:webkit` | 120 passed / 32 justified skips; zero failures, flaky results or retries |
| `npm audit --omit=dev` | Zero findings |
| Full `npm audit` | Nonzero exit: seven moderate development-package entries; zero high/critical |
| Pushed-head CI | Recorded at the final PR's actual head after push |

The browser suites retain Schedule overflow and focus restoration, Gantt
keyboard/mouse drag/cancel/touch scrolling, custom-colour contrast and focus in
both themes, same-context ownership/stale-tab protection, recovery/import/export,
failed saves, cross-view filters, viewport bounds and native zoom. New focused
text cases cover both engines, both themes and phone/desktop. The three dirty
BFCache scenarios cover successful save, failed save, and denied reader storage.
All 264 applicable browser cases passed on their first attempt, with retries
disabled locally. Chromium's eight skips are two each for mouse-only dragging
on phones, CDP phone-touch input on desktops, desktop calendar overflow on the
phone agenda, and desktop browser zoom on phones. WebKit's 32 skips comprise
20 Chromium-only BFCache cases (eight existing and 12 dirty-editor handoffs),
four native Chrome zoom cases, four CDP-touch probes, two phone mouse-drag cases
and two phone calendar-overflow cases. Normal focused reload/navigation and
failed-save export run in both engines. No new skip suppresses a failing
applicable scenario. CI covers Chromium; WebKit is local. CI's retry allowance
remains one, so its actual first-attempt outcome is checked separately.

## Limits and outstanding decisions

Keep the accepted single-writer policy: additional tabs have frozen editing,
navigation and preferences, with export available. Acquiring ownership reloads
current saved content. Personal per-user/per-tab navigation belongs to later
SaaS architecture. Unsupported/denied Web Locks fail closed to read-only;
older pre-protocol tabs must be closed or reloaded.

Deployment requires trusted HTTPS. Localhost development is supported; plain
HTTP on a phone's LAN URL is not a suitable secure context. Do not weaken locks
to enable it. [The device guide](secure-context.md) gives hosted and optional
local trusted-HTTPS workflows plus actual-device `isSecureContext`/Web Locks
checks. No physical-phone testing, deployment, certificate installation or
general accessibility certification is claimed by these emulated browser runs.

[DEP-02](phase0-dependencies.md) remains open: one minimatch advisory propagates
through seven moderate tooling entries. Its affected-range applicability still
needs upstream confirmation or a compatible patch; it is not a confirmed false
positive. No incompatible override, forced audit fix or lint downgrade was used.
[UX-01 and UX-02](phase0-followups.md) remain separate unconfirmed follow-ups:
banner layout flash was inferred, and touch bulk selection needs an actual
touch reproduction before an absolute usability claim.

## Review and post-approval gate

The one integration PR targets main and preserves PRs #8–#16 as review records.
The PR body and handoff report identify its final head SHA and actual CI runs.
Stop for review; do not merge or begin Phase 1 here.

After explicit approval, recheck the approved SHA, checks, mergeability and main
changes. Merge with a merge commit and `--match-head-commit`, without `--admin`.
Then verify clean main with lint/build/Vitest, Chromium/WebKit, green main CI and
approved-head ancestry. Only then declare Phase 0 complete, inspect which old
PRs were automatically merged, and close only verified superseded records with
no additional unintegrated work. Inventory branch/worktree cleanup separately,
checking untracked content, patch equivalence and active sessions before any
removal proposal. No deletion is authorized by this acceptance record.
