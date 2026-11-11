# Phase 0 entry gates for Phase 1

Status: four further PR #19 review corrections are implemented; their fresh
integrated verification and exact-head CI are pending. Evidence below for
`bc9f3dc`/`6c1f084`/`1c0893f` predates these corrections and is historical, not
acceptance of the changed candidate. These are the lead
developer's session defaults and required evidence, not a claim of previously
approved product policy or completed merged-main acceptance. The historical
[bug audit](phase0-audit.md), original PR #17 records and their actual failed,
flaky and passing results remain intact. This document does not declare a
published head ready or approve a merge. Publication checks and approval are
separate gates below.

Shared-workspace implementation starts only after the local data-safety gates,
verification, review, explicit user merge approval and resulting-main checks.
The [Phase 1 boundary](phase1-shared-workspace.md) defines the next scope; it
implements no authentication or backend.

## Gate A — AUD-COH-01 acknowledged local persistence

The audit demonstrated that an exclusive Web Lock can be granted before a
Chromium renderer's localStorage cache reflects the predecessor's save.
The correction must establish a canonical head and an acknowledged handoff;
delays, extra retries and a late storage event alone cannot prove freshness.
The revised contract below is implemented; complete verification of the four
review corrections is pending. See the [persistence contract](phase1-persistence.md)
for automatic crash recovery, bounded archives and the remaining loss window.
Exact published-head CI and resulting-main acceptance remain separate.

- [x] IndexedDB is the canonical local repository. A transaction establishes
  the current head and ownership-session record; a localStorage mirror or
  renderer cache is not canonical authority after repository initialization.
- [x] While holding the native Web Lock, commit a durable open-session fence
  **before `canEdit` becomes true**. If repository access or this transaction
  fails, remain read-only with reachable status/export.
- [x] A native-granted successor reads the saved head and predecessor's durable
  IDB checkpoint and claims its own fence in one transaction. Restore a valid
  newer checkpoint automatically after ordinary renderer termination; the head
  wins at its already acknowledged sequence. Do not load/autosave stale content.
- [x] Coalesce active draft-aware checkpoints asynchronously in IndexedDB with
  one in flight. LocalStorage per-input quota checks are no longer required.
  The optional immutable final bridge is accepted only when validated and
  strictly newer than the chosen IDB content; a missing bridge alone is not a
  manual-recovery or save-failure condition.
- [x] Hidden/pagehide/unmount capture attempts a fresh optional synchronous final
  bridge, aborts unfinished IDB transactions and closes the connection before
  native release; it starts no new database work while freezing. Repeated signals
  finalize once; visible/BFCache restoration reacquires with a fresh token.
  Without the bridge, input beyond the last acknowledged checkpoint/head can be
  lost on ordinary hide/navigation/close as well as a crash.
- [x] Unreadable/future canonical content or invalid ownership authority fails
  closed with readable exports and explicit recovery/reset. Invalid checkpoint
  evidence can be archived while the validated saved head is used. Never waive
  authority checks because a timeout elapsed or silently replace unreadable data.
- [x] Group equivalent earlier copies, hide identical-current content and persist
  confirmed/post-export dismissal. Bound each workspace to 10 active recovery
  rows, 20 compact ended sessions plus current, and 100 compact dismissals;
  prune oldest excess history. Remove acknowledged journals only when raw bytes
  still match and retain the original legacy source. Archives are not unlimited.
- [x] Recovery/discard decisions archive relevant evidence and explain any
  unrecoverable edits. Do not promise recovery of bytes that were never saved.
  Failed writes, terminated tabs and unavailable storage remain explicit limits;
  the complete revised regression matrix is still required.
- [x] Legacy local data is imported deliberately without overwriting it; after
  initialization, stale legacy clients or mirror writes cannot replace the
  canonical head. Older pre-upgrade tabs must close/reload.

Keep native writer exclusion and the existing frozen-secondary-tab behavior
until this contract is verified. This local repository is not a server, account,
team workspace, cross-device sync or an authorization boundary.

Required regressions include the existing grant-before-cache overwrite and its
control, close before a delayed event, real renderer termination with automatic
saved-head/newer-checkpoint recovery, stale/equal/newer optional final bridges,
durable dismissals, bounded histories, large-workspace quota and insecure-context
read-only/export behavior, sequence mismatch, IDB write/quota failure,
transaction abort, repeated lifecycle signals, StrictMode/unmount, real BFCache
restoration, and export/manual recovery while another tab waits. The known
failing assertion must become a real pass through corrected behavior, without
skipping it or marking it as an expected failure.

## Gate B — AUD-REC-01 durable occurrence consumption

The session-selected correction adds `recurrenceProcessed`, a durable boolean,
to canonical task schema **6**. It records whether the current occurrence has
already consumed its recurrence action; it is not inferred from title/date.

- [x] First completion with active recurrence consumes the occurrence and sets the marker, including
  when an end condition prevents a successor. Repeated completion cannot create
  another successor for that occurrence.
- [x] Manually reopening an occurrence does not reset the marker or restart
  recurrence. A generated successor starts with its own unprocessed marker.
- [x] Undo restores the prior task map and marker as one operation, so undoing
  first completion can remove its successor and undo consumption together.
- [x] Explicit duplication creates a new occurrence with a new identity and
  unprocessed marker. Export/import preserves a processed occurrence; importing
  or reopening must not silently reset consumption.
- [x] Add a forward v5→v6 migration without rewriting older migration steps.
  Legacy completed recurring tasks become processed; legacy incomplete tasks
  become unprocessed. Document the unavoidable ambiguity of legacy tasks that
  were completed and later reopened: their missing historical consumption data
  cannot be reconstructed reliably. Completing such a migrated incomplete task
  may generate a successor despite a historical successor already existing;
  this migration does not claim to deduplicate that unknown history.
- [x] Cover completion/reopening/recompletion, end conditions, successor
  deletion, duplication, transfer, migration, malformed markers, reload and
  grouped undo/redo. Verify both model behavior and real UI flows.

No title/date deduplication or silent recreation of a deleted successor is an
acceptable substitute for occurrence identity/consumption semantics.

## Gate C — integrated evidence, approval and verified main

- [x] Update current schema/architecture documentation to match the actual
  integrated implementation, while preserving historical audit reports.
- [x] Run required clean-install, zero-warning lint, production build, full
  Vitest and dependency checks at the integrated review head. Record actual
  counts and failures. This checked historical result predates the four review
  corrections; a fresh run is required and previous counts do not accept changed code.
- [x] Run Chromium and WebKit regression matrices in both themes and supported
  widths, including persistence/recovery, focused drafts, recurrence, imports,
  keyboard/touch, Schedule/Gantt, real Chromium BFCache and native desktop zoom.
  Keep browser-specific skips and device emulation labeled accurately. This
  checked historical result predates the four review corrections; rerun it.
- [ ] Inspect actual pushed-head CI attempts and retained artifacts. A green
  retry does not erase a first-attempt failure or a confirmed product defect.
- [ ] Review the exact head and residual risks. Obtain explicit user approval
  for that head before merging; this checklist is not merge authorization.
- [ ] Recheck main changes/checks, merge without deleting preserved work, then
  verify the resulting main with required local/CI gates and approved-head
  ancestry. Only that evidence can establish readiness to start Phase 1.

### Historical local evidence before reduced-motion and the four review corrections

The initial complete browser matrix ran in a clean verification worktree at
`bc9f3dc04c0c0c15ef16174de3e06f8a19c9ecd5`, with a separate fresh `npm ci`,
Node 24.16.0 and npm 11.13.0. Its ignored runner changes only the local preview
port and report paths; test bounds and assertions match the tracked runner.

| Gate | Actual result |
| --- | --- |
| Clean install and dependency checks | 435 packages added; 436 audited during install; production and full `npm audit` each report zero vulnerabilities |
| Lint and production build | Zero-warning lint passes; production build passes without a bundler warning |
| Vitest | 1,028 passed in 53 files; zero failures or skipped tests |
| Chromium, both themes and desktop/phone | 290 passed, 22 documented mode skips; zero failures, flakes or retries |
| WebKit, both themes and desktop/phone | 264 passed, 48 documented mode skips; zero failures, flakes or retries |
| Complete browser matrix before the follow-up below | 554 passed / 70 skipped / 624 cases; two workers, retries disabled |

Skips are explicit engine/viewport applicability: desktop mouse and native zoom,
phone drawer/touch/agenda, Chromium CDP input, and Chromium-specific real BFCache.
They are not suppressed defect cases. Emulated phone contexts do not establish
physical-device acceptance. That pass includes focused drafts, imports,
unseen final-journal recovery, recurrence, Schedule/Gantt, native desktop zoom
and real Chromium BFCache.

Independent supporting evidence includes 40/40 instrumented successful real
Chromium BFCache handoffs at the persistence implementation head `1c721a4`,
with retries disabled. Each proves final-journal identity, canonical transaction
completion, and only then successor editing. This is scoped protocol evidence,
not a substitute for the full integrated matrix above.

Earlier integration attempts remain retained: Chromium had 282 passes, 22 skips
and 8 failures from obsolete localStorage-based BFCache fixtures; WebKit had
260 passes, 48 skips and 4 failures from a close helper that returned before
the two documents terminated. The corrected fixtures assert canonical storage
and actual document closure. No runtime change, retry increase, expected-failure
annotation or new skip was used to clear those failures.

### Historical reduced-motion follow-up before the four review corrections

At published head `6c1f084`, push CI passed both engines without retries. PR
merge-ref CI was green but its WebKit artifact recorded **263 passed, one flaky,
48 skipped and one retry**: the toast contrast assertion initially measured
1:1 and passed on retry. That head was not accepted or marked ready. Its raw
reports, trace and first-attempt failure remain retained. A readable toast frame
and the computed-style poll differ in that trace; exact WebKit timing is an
inference, not proof of settled color-token failure or a frozen JavaScript clock.

Reduced-motion presentation now disables decorative CSS animations/transitions
instead of shortening opacity-zero entry animations to 0.01ms. No application
state, focus, dismissal or removal depends on their completion events. Ordinary
motion remains unchanged. A deterministic native-browser regression pauses the
animation timeline and checks immediate dialog, confirmation and toast contrast
and opacity, dismissal, plus the ordinary-motion control. It fails before this
change and passes in all eight projects afterward, with no skips or retries.
Existing contrast thresholds and assertions remain intact.

This follow-up changes CSS and adds one browser case per project, so the prior
554/70 matrix is historical evidence, not acceptance of the changed head. The
full local matrix and both engine CI artifacts must be checked again. The
published head and actual updated counts are recorded outside the source commit
in the delivery handoff and PR metadata; no passing result is presumed here.

The final delivery handoff and [PR #19](https://github.com/riishapKumar/planner/pull/19)
record the published SHA, exact-head CI runs/artifacts and actual retry attempts.
Documentation-only follow-ups do not replace those CI checks. Explicit approval
of that published head and verification of the merged main are still required.
Physical-device limitations and legacy-v5 recurrence ambiguity remain recorded.

## Mobile release evidence and UX follow-ups

Physical phones/tablets are unavailable in this environment, so the physical
mobile smoke gate is **pending**, not passed. Before claiming supported mobile
release readiness, test the trusted-HTTPS build on actual Android Chrome and
iOS Safari, record device/OS/browser/origin, and exercise first-touch selection,
bulk complete/undo, scrolling versus dragging, picker/editing, save/reload,
cross-tab handoff/recovery and reachable status/export. Use the
[device verification guide](secure-context.md); emulated WebKit/Chromium does
not substitute for native hardware evidence. Do not alter certificates or
personal devices without their owner's authorization.

UX-01 is a separate, unconfirmed, noncritical ownership-banner layout-flash
concern. It is not the physical-device gap and is not a blocker unless a real
reproduction establishes material impact. Repeated startup/BFCache geometry,
focus and visual evidence can investigate it in real browsers; a persistent
reader banner is expected. UX-02's touch corrections have browser-emulated
evidence, while physical verification remains pending. Neither item supports
an unqualified screen-reader, physical-device or universal accessibility claim.
