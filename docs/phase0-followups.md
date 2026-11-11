# Phase 0 decisions and follow-ups

## Current correction candidate

The subsequent audit findings now have implementation contracts in PR #19:
[AUD-COH-01 persistence](phase0-readiness.md#gate-a--aud-coh-01-acknowledged-local-persistence)
and [AUD-REC-01 recurrence](phase1-recurrence-contract.md). The integrated
candidate must pass the [entry gates](phase0-readiness.md); its review/merge/main
verification remains separate from the old audit head's status below. Phase 1's
shared-workspace decisions are recorded in [its boundary](phase1-shared-workspace.md).
No backend, shared writes or account membership is delivered by this correction.

## Historical audit status — 2026-11-10

Phase 0 was approved, merged through [PR #17](https://github.com/riishapKumar/planner/pull/17),
and verified on main `adcdb902`. The [subsequent bug audit](phase0-audit.md)
records additional confirmed defects, corrections, verification, and remaining
limits. The pre-merge status in the original ledger below is historical.

**AUD-COH-01, P1, confirmed and open:** at old audit head `eb6deb15`, Chromium
can grant the workspace writer lock before its localStorage cache reflects the
previous writer's successful save. Draft [PR #19](https://github.com/riishapKumar/planner/pull/19)
is blocked from merging; no coherence correction is delivered. The actual local
wrapper remains `{version, state}`; canonical state and exported backups remain
schema 5. The corrective choice is an acknowledged canonical-persistence
handoff or a fail-closed handoff policy, with verification before this issue
can close. The [audit record](phase0-audit.md#aud-coh-01--storage-cache-coherence)
preserves the instrumented reproduction, exact failed/flaky CI outcomes, and
946-unit, Chromium 274 passed/22 skipped and WebKit 248 passed/48 skipped local
results at tested source `eb6deb15`, without treating them or a successful
retry as readiness.

UX-02 now has actual emulated-touch evidence: selection works, but its initial
control was transparent, and the 320px bulk bar extended outside the viewport.
The audit fixes both, plus tablet management controls. Physical-device
verification remains outstanding. UX-01's possible banner flash remains
unconfirmed. DEP-02 is closed following the upstream range correction and fresh
zero-finding audits; see the [current dependency status](phase0-dependencies.md).

The audit also records an unresolved recurring-task reopening behavior requiring
a durable occurrence/consumption contract. It is not hidden by passing tests.

## Original decision ledger

Historical context: the ownership reload statements below express the intended
freshness requirement. AUD-COH-01 establishes that the old Web Lock plus cached
localStorage read did not guarantee it. The accepted frozen-reader policy stays
in place. No reliable coherence correction or new persistence architecture is
delivered within this audit.

This ledger separates accepted product scope from concerns that still need
reproduction. It does not declare Phase 0 complete. The final integration PR
requires review and explicit merge approval, followed by verification of the
resulting main commit. The [final integration record](phase0-final-integration.md) owns the
focused-editor draft-loss correction, zoom investigation, exact-head results,
and final readiness recommendation.

## Accepted: one writer and frozen secondary tabs

One tab edits a workspace on its origin. Additional tabs remain clearly
read-only, including navigation and preferences; export stays available and
saved content can refresh. A waiting tab must reload current saved content under
ownership before edits become available. This frozen secondary-tab behavior is
an accepted Phase 0 trade-off, not a regression requiring the lock to be relaxed.

Separating personal navigation/preferences from shared content belongs to the
later SaaS architecture. That future design must preserve content ownership
while deciding which per-user/per-tab state is independent. No backend,
authentication, tenancy, billing, or shared editing is authorized by this ledger.
Plain-HTTP LAN phone access stays read-only when secure coordination is
unavailable; see [trusted HTTPS and device checks](secure-context.md).

## UX-01 — possible ownership-banner layout flash

Status: unconfirmed, noncritical follow-up. A short layout shift was inferred
from the pending-ownership banner and its conditional removal in code; it has
not been independently observed. Do not describe the flash as a measured defect.

To investigate, record repeated secure-context startup and BFCache-restoration
runs with a saved workspace, including a throttled run. Capture the banner,
toolbar position, focus, and any layout-shift evidence as ownership changes. A
reader's persistent explanatory banner is expected behavior. If an unintended
flash is observed, record its duration and user impact before proposing a
layout correction; ownership must still be established before editing.

## UX-02 — touch bulk-selection discoverability and usability

Status: unconfirmed, noncritical follow-up. Card selection controls use hover
and focus visibility in the current implementation, which warrants a touch
check. Source inspection does not establish that touch selection is impossible.

Use an actual touch-based run with a disposable workspace on a trusted origin.
Start without hover or keyboard focus, record the first-touch behavior and
whether a person can discover and enter selection mode, then select two tasks
and perform a reversible bulk action such as complete/undo. Distinguish tapping
the card, tapping its selection control, scrolling, and dragging. Capture a
screen recording, browser/device details, expected behavior, and the observed
result. A Playwright mouse click at a phone width is not this reproduction;
emulated touch and physical-device evidence must be labelled separately.

If a specific interaction fails or the control cannot be discovered, document
that observed failure and propose a bounded mobile affordance. Until then,
retain this concern without an absolute “cannot select” claim. Promote it to a
release blocker only if reproduction establishes critical workflow impact.

## DEP-02 — development-dependency advisory

Keep DEP-02 open in the [dependency review](phase0-dependencies.md). The captured
audit contains seven moderate inherited package entries for the minimatch
advisory, with applicability/range investigation still required. Production
audit results do not erase this tooling finding. Use the final integration
audit for current counts; do not suppress the advisory, force incompatible
overrides, or downgrade working lint/accessibility tooling to clear the report.

## Browser coverage and retry history

The current workflow runs Chromium journeys, including real BFCache restoration
and desktop browser zoom. WebKit is currently verified locally. The earlier
claim that CI never runs BFCache or zoom is incorrect.

[CI run 41273652870](https://github.com/riishapKumar/planner/actions/runs/41273652870)
at `0a2e24e5cfc6389d6a9303715f8def33a5df4e94` concluded successfully with
107 passed, one flaky, and eight skipped. Its light-desktop 200% zoom case failed
once and passed on retry; it is not a clean first-attempt pass. The final
integration acceptance record must identify the investigated cause, correction,
repeat-test evidence, and the actual pushed-head CI outcome. Neither retries nor
historical green checks substitute for that evidence.
