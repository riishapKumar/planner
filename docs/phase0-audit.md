# Phase 0 bug audit — 2026-11-10

Base: main `adcdb902cd3c945623af21e680b15c910b2b29ab`, following the approved
and verified integration in [PR #17](https://github.com/riishapKumar/planner/pull/17).
This is a subsequent audit and correction branch, `phase-0/bug-hunt`. Its fixes
require review before merging. Phase 1/backend/authentication/tenancy/billing
work has not started.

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
| Plan transfer | Meeting-only attendees and custom priorities disappear; meeting attendee IDs retain source identities | Preserve referenced metadata, give imported records fresh identities and rewire every reference. Actual download/import/reload journeys failed before the fix and now pass. |
| Import/recovery | Accepted malformed plan fields crash controls; duplicate IDs can overwrite records; valid reserved JSON keys disappear or crash derived statistics | Validate identities/version, normalize incoming content, preserve own keys during repair/migration, and use safe derived dictionaries. Canonical schema remains 5. |
| Undo/filtering | Undoing creation leaves active member/label/priority filters referencing removed records and hides tasks | Keep personal filter choices while removing only references absent from restored content. |
| Calendar instant | A February 9 a.m. Pacific meeting exports `01:00Z` instead of `17:00Z`; summer and half-hour-offset exports also shift | Export the actual Date instant in UTC once. Real downloads test Pacific winter/summer, India and UTC in both engines, themes and sizes. |
| Calendar text / invalid imports | UTF-16 line splitting corrupts emoji/overshoots UTF-8 octet bounds; non-date/overflow duration values can throw; inherited provider names resolve to non-provider objects | Fold by UTF-8 code point, validate a representable meeting interval, and select only registered own provider keys. Invalid imported meetings remain editable with scheduling/export disabled until corrected. |
| Meeting date / time | Clear date silently reschedules to today; TimePicker lacks focused listbox/arrow selection and predictable focus return | Clear to null, require a real date before time selection/export, and support active-descendant keyboard selection, Enter, Escape, Tab, touch selection and trigger toggling. |
| Workspace shortcuts | N changes the selected task behind a delete confirmation; property-listbox Ctrl+Z undoes task content; Ctrl+/ moves focus outside a modal | Pause workspace commands while the shared overlay stack owns interaction. Board shortcuts and palette open/close remain covered. |
| Touch / responsive UI | Initial card selection is transparent, 320px bulk actions run offscreen, and 768px management actions depend on hover | Expose controls when hover is unavailable and bound/wrap the bulk bar. Selection worked before; this fixes discovery and reachable actions. |
| Navigation / task lists | Menus/drawer ignore Escape, open drawer retains modal semantics after desktop resize, stable focus is lost, and completed My Tasks beyond the first 20 are inaccessible | Shared topmost Escape handling, stable trigger restoration, breakpoint cleanup and completed-task continuation. Filtered-empty states expose recovery. |
| Schedule / Gantt | Archiving a keyboard-opened task loses focus; filtered Gantt claims dates are missing; reserved bucket IDs start collapsed; Escape still applies a dragged date change | Restore a surviving view/modal control, distinguish hidden results, use own-state lookups and cancel the drag before release. The minimal Escape correction overlaps an already-present uncommitted fix; its resize features were not imported. |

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

## Verification record

At the unchanged baseline, zero-warning lint/build and all 862 unit tests passed;
the original Chromium suite passed 144 with eight documented skips. New targeted
tests then reproduced failures in both Chromium and WebKit. Tests and raw
before-fix traces/screenshots were retained before their respective fixes.

| Combined branch gate | Result |
| --- | --- |
| Fresh `npm ci` | Passed, before starting audit previews |
| Lint | Passed, zero warnings |
| Production build | Passed |
| Vitest before PR #18 integration | 928 passed / 46 files, `--maxWorkers=2` |
| Full Chromium before PR #18 integration | 262 passed / 18 mode skips; zero failures, flaky results or retries |
| Full WebKit before PR #18 integration | 238 passed / 42 mode skips; zero failures, flaky results or retries |
| Vitest after PR #18 integration | 946 passed / 48 files, normal `npm run test:run` with inherited two-worker configuration |
| Full Chromium / WebKit after PR #18 integration | Actual final run counts and attempt records are recorded in the audit PR and handoff before review |
| Production `npm audit` | Zero findings |
| Full `npm audit` | Zero findings |
| CI | Actual pushed-head report linked in the audit PR after verification |

The unit worker limit bounds simultaneous processes; it changes neither retries,
assertions nor test timeouts. One earlier storage-agent run under simultaneous
browser load hit the existing 5000 ms focused-typing timeout (887/888 passed).
It was recorded, then the full bounded-worker suite passed. Product/harness
findings are kept distinct: a transfer locator was corrected, transient dialog
opacity was awaited observably, and WebKit-specific trigger focus was fixed.
No failing scenario was removed or assertion weakened to make the audit green.
Final browser JSON records actual attempts, unexpected failures and skips.

DEP-02 closes because upstream corrected its affected range on 2026-11-04 to
`>=7.0.0, <11.0.1`; the unchanged installed minimatch is 3.1.5. This is an
applicability correction, not a dependency patch or suppressed audit. Historical
seven-moderate results remain in the [dependency review](phase0-dependencies.md).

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
requires trusted HTTPS/localhost and Web Locks. Recovery copies remain tab
memory and need export before reload, tab close or process termination. No
durable failed-save journal or collaborative cloud editing was added.

An inspection concern about bare-state per-plan export was investigated but no
real user route bypassing editor blur/close capture was reproduced; it was not
classified as a confirmed defect or changed speculatively.

Raw evidence is retained in the originating audit chat's projectless `work/`
directory: baseline reports, before/after editor/calendar probes, transfer
reports, final combined browser JSON, view/UI matrices, recurrence probe and
fresh audit JSON. The final handoff records the review head and CI links.
