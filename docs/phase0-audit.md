# Phase 0 bug audit — 2026-11-10

> Follow-up readiness work: this document preserves the audit at `9f2fc05`,
> including its open findings and failed/flaky CI. PR #19 now contains the
> transactional writer-session correction and schema-6 recurrence contract;
> [current entry gates](phase0-readiness.md) own their integrated verification,
> review and resulting-main status. Historical "open/no fix" statements below
> describe that earlier audit head, not the new implementation. Old results are
> retained and are not substituted for the changed candidate's checks.

Base: main `adcdb902cd3c945623af21e680b15c910b2b29ab`, following the approved
and verified integration in [PR #17](https://github.com/riishapKumar/planner/pull/17).
This is a subsequent audit and correction branch, `phase-0/bug-hunt`. Its fixes
require review before merging. Phase 1/backend/authentication/tenancy/billing
work has not started.

Current gate: [PR #19](https://github.com/riishapKumar/planner/pull/19) remains
draft. **AUD-COH-01 is a confirmed P1 storage-cache coherence defect at old head
`eb6deb15a76b7e2b282aedd72ddd2e17664cb3d5`. It remains OPEN and blocks merging.**
No coherence correction is delivered; the audit is not ready for acceptance.
Earlier passing suites below remain
evidence of their actual runs, not proof that this race was absent.

During this audit, [PR #18](https://github.com/riishapKumar/planner/pull/18)
landed on main `2f0907314860f32ef3e11fd81f0be8200537d8bb`. A normal merge
(`6342516`) brings its Schedule month picker, Gantt resize handles, cancellation,
tooltip/invalidation behavior and bounded Vitest workers into this branch. The
single Gantt conflict was resolved by retaining those features and the audit's
focus/filter/own-key corrections, with one shared drag-cancellation hook.
Full checks are repeated after that integration; prior results are labelled.

The user requested a broad search for Phase 0 bugs. This audit reruns existing
gates and adds adversarial workflows where the old suite had blind spots. It
does not claim to establish that every possible bug has been found.

## Scope and preservation

At the start, the original checkout had active, uncommitted work on
`codex/schedule-picker-gantt-resize`, including month-picker/Gantt-resize changes
and its own development/preview servers. That work subsequently landed through
PR #18. The checkout was inspected read-only by this audit. The audit
uses isolated worktrees from the merged baseline; no existing checkout,
untracked file, branch or running feature server was overwritten or removed.

Dedicated audit preview ports were 4185–4188. The final local runner is an
ignored copy of the normal Playwright configuration on 4188 because another
active checkout uses 4173. Its test directory/output paths point to this audit
worktree; test behavior and bounds remain unchanged. CI retains the normal 4173
configuration. Each test uses isolated fixture storage, never personal browser
data. Full-browser Windows probes use `BFCACHE_CHANNEL=chrome` and
`ZOOM_CHANNEL=chrome`.

## Confirmed defects and corrections

| Area | Reproduced impact | Correction / evidence |
| --- | --- | --- |
| Storage coherence — AUD-COH-01, P1, OPEN | Chromium grants the writer lock while the new owner's localStorage cache still returns OLD after the prior writer successfully saved X; a late storage event is ignored once the recipient is considered owner | Confirmed by instrumented real-browser handoffs. Blocks merging draft PR #19; no coherence fix is delivered. See the evidence and required contract below. |
| Plan transfer | Meeting-only attendees and custom priorities disappear; meeting attendee IDs retain source identities | Preserve referenced metadata, give imported records fresh identities and rewire every reference. Actual download/import/reload journeys failed before the fix and now pass. |
| Import/recovery | Accepted malformed plan fields crash controls; duplicate IDs can overwrite records; valid reserved JSON keys disappear or crash derived statistics | Validate identities/version, normalize incoming content, preserve own keys during repair/migration, and use safe derived dictionaries. Canonical schema remains 5. |
| Undo/filtering | Undoing creation leaves active member/label/priority filters referencing removed records and hides tasks | Keep personal filter choices while removing only references absent from restored content. |
| Calendar instant | A February 9 a.m. Pacific meeting exports `01:00Z` instead of `17:00Z`; summer and half-hour-offset exports also shift | Export the actual Date instant in UTC once. Real downloads test Pacific winter/summer, India and UTC in both engines, themes and sizes. |
| Calendar text / invalid imports | UTF-16 line splitting corrupts emoji/overshoots UTF-8 octet bounds; non-date/overflow duration values can throw; inherited provider names resolve to non-provider objects | Fold by UTF-8 code point, validate a representable meeting interval, and select only registered own provider keys. Invalid imported meetings remain editable with scheduling/export disabled until corrected. |
| Meeting date / time | Clear date silently reschedules to today; TimePicker lacks focused listbox/arrow selection and predictable focus return | Clear to null, require a real date before time selection/export, and support active-descendant keyboard selection, Enter, Escape, Tab, touch selection and trigger toggling. |
| Workspace shortcuts | N changes the selected task behind a delete confirmation; property-listbox Ctrl+Z undoes task content; Ctrl+/ moves focus outside a modal | Pause workspace commands while the shared overlay stack owns interaction. Board shortcuts and palette open/close remain covered. |
| Touch / responsive UI | Initial card selection is transparent, 320px bulk actions run offscreen, and 768px management actions depend on hover | Expose controls when hover is unavailable and bound/wrap the bulk bar. Selection worked before; this fixes discovery and reachable actions. |
| Navigation / task lists | Menus/drawer ignore Escape, open drawer retains modal semantics after desktop resize, stable focus is lost, and completed My Tasks beyond the first 20 are inaccessible | Shared topmost Escape handling, stable trigger restoration, breakpoint cleanup and completed-task continuation. Filtered-empty states expose recovery. |
| Schedule / Gantt | Archiving a keyboard-opened task loses focus; filtered Gantt claims dates are missing; reserved bucket IDs start collapsed; Escape still applies a dragged date change | Restore a surviving view/modal control, distinguish hidden results, use own-state lookups and cancel the drag before release. The Escape correction overlapped the then-uncommitted feature work; the later normal merge of PR #18 now preserves its richer resize and cancellation behavior. |

The storage, UI and view reports give individual reproductions, severity,
before/after evidence, compatibility details and bounded coverage:

- [Data safety and plan transfer](phase0-audit-storage.md)
- [Touch, keyboard, navigation and My Tasks](phase0-audit-ui.md)
- [Schedule and Gantt](phase0-audit-views.md)

The calendar correction follows the actual-instant behavior of
[Date.toISOString](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/toISOString)
and the UTF-8/content-line guidance in [RFC 5545 section 3.1](https://www.rfc-editor.org/rfc/rfc5545#section-3.1).
The existing regex/duration-only calendar tests had not verified the exported
instant. New timezone-scoped subprocess tests also detect that bug on UTC CI.

## AUD-COH-01 — storage-cache coherence

This is a confirmed data-safety defect, distinct from the accepted single-writer
and frozen-secondary-tab policy. Instrumented Chromium evidence records writer A
successfully setting the workspace to X **before** tab B receives the Web Lock
grant, while B's grant-time localStorage read still returns OLD. The delayed
`storage` event arrives after B is considered the writer and is ignored. The old
cached snapshot can therefore become the basis of a new owned save; exclusivity
did not establish that the new writer had current saved content.

The observed order is consistent with Chromium 156.0.8078.4's implementation:
`GetItem` uses a renderer cache and `SetItem` issues a remote `Put` without
waiting for its callback. The cache/grant ordering above is measured evidence;
the explanation connecting it to separate asynchronous browser mechanisms is
an inference supported by the pinned [Chromium cache source](https://raw.githubusercontent.com/chromium/chromium/156.0.8078.4/third_party/blink/renderer/modules/storage/cached_storage_area.cc)
and [storage interface](https://raw.githubusercontent.com/chromium/chromium/156.0.8078.4/third_party/blink/public/mojom/dom_storage/storage_area.mojom).
No Web Lock failure or premature release was observed.

After correction of the instrumentation/harness, the instrumented reproduction
ran **40 cases with retries disabled: 38 passed and two failed**, both in the
dark-desktop Chromium project. This is a before-fix reproduction, not a passing
coherence result or evidence that the product correction has been verified.

A deterministic regression was committed in `50c58b8` using the existing API
and unchanged `{version, state}` wrapper: its positive control passes and its
known P1 case fails. The failing case remains an ordinary enabled test, not
removed, skipped, or marked `it.fails`; the suite is deliberately red and the
draft remains blocked. This commit adds tests only after `eb6deb15`, not a fixed
product head. The full-suite run has 947 passes and this one failure across 49 files (948 tests total), with no skipped tests.

### Design alternatives — not implemented

A proposed mitigation used an opaque local-wrapper `commitId` and late-event
handling. Independent review identified an unprotected execution: B can edit
and write Y from OLD, then close/release before the delayed X event arrives;
if A has also closed, overwritten X has no remaining recoverable copy. This
counterexample makes that proposal insufficient. It is **not delivered** as a
coherence fix, and no `commitId` is added to the actual storage wrapper.

The actual wrapper remains `{version, state}`; canonical workspace state and
exported backup schema remain **5**, with no canonical migration or durable
draft journal. Existing pre-ownership tabs must still close/reload, but that
requirement does not repair the race between current clients.

The corrective choice is an acknowledged canonical-persistence handoff that
establishes current content before stale edits/writes are possible, or a
fail-closed handoff policy that refuses editing when freshness cannot be
established. A transactional persistence contract may be part of that decision.
Either choice must cover a close before delayed events arrive and requires a
separately scoped decision, implementation and real verification before
AUD-COH-01 can close. This broad bug audit delivers neither a new storage
architecture nor a durable-format change. Do not weaken writer exclusion,
replay late content over current edits, or treat an arbitrary delay or
successful retry as proof of freshness.

## Historical verification through old audit head `eb6deb15`

At the unchanged baseline, zero-warning lint/build and all 862 unit tests passed;
the original Chromium suite passed 144 with eight documented skips. New targeted
tests then reproduced failures in both Chromium and WebKit. Tests and raw
before-fix traces/screenshots were retained before their respective fixes.

The following results preserve earlier local gates, including explicitly marked
runs before the PR #18 integration. They are not new-head results, and none
establishes that AUD-COH-01 is corrected.

| Combined branch gate | Result |
| --- | --- |
| Fresh `npm ci` | Passed, before starting audit previews |
| Lint | Passed, zero warnings |
| Production build | Passed |
| Vitest before PR #18 integration | 928 passed / 46 files, `--maxWorkers=2` |
| Full Chromium before PR #18 integration | 262 passed / 18 mode skips; zero failures, flaky results or retries |
| Full WebKit before PR #18 integration | 238 passed / 42 mode skips; zero failures, flaky results or retries |
| Vitest after PR #18 integration | 946 passed / 48 files, normal `npm run test:run` with inherited two-worker configuration |
| Full Chromium after PR #18 integration, tested source `eb6deb15` | 274 passed / 22 mode skips; this local passing run did not exclude the later confirmed coherence race |
| Full WebKit after PR #18 integration, tested source `eb6deb15` | 248 passed / 48 mode skips; no current-client Chromium coherence guarantee is inferred |
| Production `npm audit` | Zero findings |
| Full `npm audit` | Zero findings |
| Push CI at `eb6deb15` | [42962526439](https://github.com/riishapKumar/planner/actions/runs/42962526439) failed: light-phone Chromium BFCache case failed both attempts |
| PR CI at `eb6deb15` | [42962560250](https://github.com/riishapKumar/planner/actions/runs/42962560250) succeeded with a dark-desktop Chromium BFCache retry/flaky result; not a clean pass |
| Instrumented coherence reproduction before fix | 40 cases, 38 passed / two dark-desktop Chromium failures, retries disabled |
| Deterministic regression `50c58b8`, tests only | Positive control passes / known P1 case fails; ordinary enabled regression remains deliberately red; full suite 947 passed / one failed, 49 files |
| Coherence correction / merge gate | Not delivered; AUD-COH-01 remains P1 OPEN and blocks merging draft PR #19 |

The unit worker limit bounds simultaneous processes; it changes neither retries,
assertions nor test timeouts. One earlier storage-agent run under simultaneous
browser load hit the existing 5000 ms focused-typing timeout (887/888 passed).
It was recorded, then the full bounded-worker suite passed. Product/harness
findings are kept distinct: a transfer locator was corrected, transient dialog
opacity was awaited observably, and WebKit-specific trigger focus was fixed.
No failing scenario was removed or assertion weakened to make the audit green.
Final browser JSON records actual attempts, unexpected failures and skips.
In particular, the successful PR CI job does not erase its retry, the failed
push run, or the confirmed cache race. The other verified corrections remain
available for review, but this audit finishes with AUD-COH-01 open; no readiness
claim follows from the 946-unit, Chromium 274 passed/22 skipped and WebKit 248
passed/48 skipped local results. This documentation update leaves tested
product source `eb6deb15` unchanged and does not represent a corrected product
head. A safe correction requires its own contract, local/CI evidence, review,
explicit merge
approval and resulting-main checks.

DEP-02 closes because upstream corrected its affected range on 2026-11-04 to
`>=7.0.0, <11.0.1`; the unchanged installed minimatch is 3.1.5. This is an
applicability correction, not a dependency patch or suppressed audit. Historical
seven-moderate results remain in the [dependency review](phase0-dependencies.md).

## Current draft verification — known failure retained

After adding only the deterministic regression to tested product source
`eb6deb15`, lint again passed with zero warnings and the production build passed.
Full Vitest ran 948 tests across 49 files: **947 passed and one failed**, precisely
the enabled AUD-COH-01 overwrite assertion. Its cache-before-grant control passed.
There were no skipped unit tests. This is evidence of the open blocker, not a
successful acceptance run. No product fix or changed persistence format follows
the earlier browser runs. Exact published-head CI and review state belong to
PR #19 and the final audit handoff; no successful browser rerun is implied after
adding this regression.

## Confirmed residual — recurring-task reopening

**AUD-REC-01, P2, open behavior/identity contract.** Completing a weekly task due
2028-02-29 generates its 2028-03-07 successor. Manually marking the original
incomplete retains that successor; completing the original again creates a
second pending successor on the same date. The isolated reducer/history probe
records three total tasks/two pending. This probe is model-level evidence;
UI handlers were source-checked, not represented as a browser reproduction.

Ctrl+Z is different: undo restores the complete pre-completion task map and
removes the generated successor, so recompletion creates only one successor.
An independent same-title/same-date task is a valid counterexample to inferred
deduplication. The current monthly `recurrenceAnchor` stores day-of-month
information, not series identity.

A safe fix needs a durable rule for occurrence consumption/successor identity,
including reopening, deletion, transfer, duplicates and legacy data. Clearing
recurrence on completed originals changes visible reopening semantics. This
audit does not silently choose that policy or add schema metadata. The confirmed
residual is deliberately reported alongside the passing suites.

## Remaining limits

Touch evidence is emulated; no physical phone/tablet, native screen reader,
every timezone, prolonged endurance session, or exhaustive accessibility/security
certification is claimed. UX-01 banner flash remains unconfirmed. Physical
verification of the corrected discovery/selection flows is still outstanding.

One-writer/frozen-secondary-tab behavior remains accepted. Editing still
requires trusted HTTPS/localhost and Web Locks; current-content verification at
handoff is an additional invariant absent in AUD-COH-01, not an existing
guarantee supplied by the lock. Recovery copies remain tab
memory and need export before reload, tab close or process termination. No
durable failed-save journal or collaborative cloud editing was added.

An inspection concern about bare-state per-plan export was investigated but no
real user route bypassing editor blur/close capture was reproduced; it was not
classified as a confirmed defect or changed speculatively.

Raw evidence is retained in the originating audit chat's projectless `work/`
directory: baseline reports, before/after editor/calendar probes, transfer
reports, final combined browser JSON, view/UI matrices, recurrence probe and
fresh audit JSON. The final handoff records the review head and CI links.
