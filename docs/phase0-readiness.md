# Phase 0 entry gates for Phase 1

Status: readiness checklist for the current session, 10 November 2026. These
are the lead developer's session defaults and required evidence, not a claim
of previously approved product policy or completed acceptance. The historical
[bug audit](phase0-audit.md), original PR #17 records and their actual failed,
flaky and passing results remain intact. This document does not declare a
final head ready, approve a merge, or invent replacement test counts.

Shared-workspace implementation starts only after the local data-safety gates,
verification, review, explicit user merge approval and resulting-main checks.
The [Phase 1 boundary](phase1-shared-workspace.md) defines the next scope; it
implements no authentication or backend.

## Gate A — AUD-COH-01 acknowledged local persistence

The audit demonstrated that an exclusive Web Lock can be granted before a
Chromium renderer's localStorage cache reflects the predecessor's save.
The correction must establish a canonical head and an acknowledged handoff;
delays, extra retries and a late storage event alone cannot prove freshness.
The session-selected contract below is under implementation/verification;
completion must be established from the integrated code and actual tests.

- [ ] IndexedDB is the canonical local repository. A transaction establishes
  the current head and ownership-session record; a localStorage mirror or
  renderer cache is not canonical authority after repository initialization.
- [ ] While holding the native Web Lock, commit a durable open-session fence
  **before `canEdit` becomes true**. If repository access or this transaction
  fails, remain read-only with reachable status/export.
- [ ] A successor checks the durable predecessor fence before accepting edits
  or writes. It must not load an older head and autosave it while waiting for
  the predecessor's final content.
- [ ] Capture the closing owner's latest draft-aware snapshot synchronously
  as an immutable final journal. Validate its predecessor/session identity,
  base and sequence before using it. Repeated lifecycle events cannot mutate
  an already finalized journal into different content.
- [ ] Transactionally consume the validated final journal/seal into the
  canonical head and resolve the predecessor fence. A successor must not edit
  until that transaction succeeds; merely seeing a journal is insufficient.
- [ ] A pending checkpoint is explicitly `final: false` and cannot seal an
  ownership session. Exercise journal writes/capacity checks while the owner
  is active, before relying on close/pagehide, and surface failure with export.
  A capacity check does not guarantee a later write cannot fail.
- [ ] Missing, stale, partial, invalid or mismatched final proof fails closed.
  Preserve canonical content and raw recovery evidence; provide export and an
  explicitly confirmed manual recovery/archive path. Never clear an unresolved
  fence because a timeout elapsed or replace unreadable content with seed data.
- [ ] Recovery/discard decisions archive relevant evidence and explain any
  unrecoverable edits. Do not promise recovery of bytes that were never saved.
  Failed writes, terminated tabs and unavailable storage remain tested limits.
- [ ] Legacy local data is imported deliberately without overwriting it; after
  initialization, stale legacy clients or mirror writes cannot replace the
  canonical head. Older pre-upgrade tabs must close/reload.

Keep native writer exclusion and the existing frozen-secondary-tab behavior
until this contract is verified. This local repository is not a server, account,
team workspace, cross-device sync or an authorization boundary.

Required regressions include the existing grant-before-cache overwrite and its
control, close before a delayed event, prior owner termination, missing final
proof, pending-versus-final checkpoints, sequence mismatch, write/quota failure,
transaction abort, repeated lifecycle signals, StrictMode/unmount, real BFCache
restoration, and export/manual recovery while another tab waits. The known
failing assertion must become a real pass through corrected behavior, without
skipping it or marking it as an expected failure.

## Gate B — AUD-REC-01 durable occurrence consumption

The session-selected correction adds `recurrenceProcessed`, a durable boolean,
to canonical task schema **6**. It records whether the current occurrence has
already consumed its recurrence action; it is not inferred from title/date.

- [ ] First completion with active recurrence consumes the occurrence and sets the marker, including
  when an end condition prevents a successor. Repeated completion cannot create
  another successor for that occurrence.
- [ ] Manually reopening an occurrence does not reset the marker or restart
  recurrence. A generated successor starts with its own unprocessed marker.
- [ ] Undo restores the prior task map and marker as one operation, so undoing
  first completion can remove its successor and undo consumption together.
- [ ] Explicit duplication creates a new occurrence with a new identity and
  unprocessed marker. Export/import preserves a processed occurrence; importing
  or reopening must not silently reset consumption.
- [ ] Add a forward v5→v6 migration without rewriting older migration steps.
  Legacy completed recurring tasks become processed; legacy incomplete tasks
  become unprocessed. Document the unavoidable ambiguity of legacy tasks that
  were completed and later reopened: their missing historical consumption data
  cannot be reconstructed reliably. Completing such a migrated incomplete task
  may generate a successor despite a historical successor already existing;
  this migration does not claim to deduplicate that unknown history.
- [ ] Cover completion/reopening/recompletion, end conditions, successor
  deletion, duplication, transfer, migration, malformed markers, reload and
  grouped undo/redo. Verify both model behavior and real UI flows.

No title/date deduplication or silent recreation of a deleted successor is an
acceptable substitute for occurrence identity/consumption semantics.

## Gate C — integrated evidence, approval and verified main

- [ ] Update current schema/architecture documentation to match the actual
  integrated implementation, while preserving historical audit reports.
- [ ] Run required clean-install, zero-warning lint, production build, full
  Vitest and dependency checks at the integrated review head. Record actual
  counts and failures; previous counts are not acceptance for changed code.
- [ ] Run Chromium and WebKit regression matrices in both themes and supported
  widths, including persistence/recovery, focused drafts, recurrence, imports,
  keyboard/touch, Schedule/Gantt, real Chromium BFCache and native desktop zoom.
  Keep browser-specific skips and device emulation labeled accurately.
- [ ] Inspect actual pushed-head CI attempts and retained artifacts. A green
  retry does not erase a first-attempt failure or a confirmed product defect.
- [ ] Review the exact head and residual risks. Obtain explicit user approval
  for that head before merging; this checklist is not merge authorization.
- [ ] Recheck main changes/checks, merge without deleting preserved work, then
  verify the resulting main with required local/CI gates and approved-head
  ancestry. Only that evidence can establish readiness to start Phase 1.

Implementation status, exact SHAs, final counts, CI links and decisions about
residuals are intentionally pending the integrating developer's actual results.
This document itself changes no runtime behavior or persistence format.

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
