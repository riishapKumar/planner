# Phase 0D — local ownership and recovery

> Historical note — 2026-11-10: this original increment's behavior and counts are
> retained as evidence. The latest-state reload claims and passing tests did not
> cover the Chromium cache/grant race subsequently confirmed at `eb6deb15`.
> [AUD-COH-01](phase0-audit.md#aud-coh-01--storage-cache-coherence) remains P1
> OPEN and blocks merging draft PR #19; no coherence fix is delivered. The actual
> wrapper stays `{version, state}` and canonical/export schema remains 5.

Starting point: `fe8e241` (contrast corrections plus refreshed agent context).
Implementation branch: `work/phase0-storage`, to be integrated after the Schedule
and Gantt changes. No canonical persisted-format change: schema remains **5**.

## Reproduced defect and scope

Before this change, every provider scheduled a localStorage write on mount and
every pagehide/unmount flushed its own React snapshot. There was no ownership
check, so a stale tab could overwrite a newer task through an edit, preference
change, or merely closing. The root acceptance work records the two-tab browser
reproduction separately. This increment fixes that write boundary rather than
adding merge, server, or collaboration behavior.

Startup also accessed reminder storage without protection; reset directly removed
the workspace with no confirmation and no exclusive ownership. An unreadable
workspace was backed up best-effort and then replaced automatically by seed data.

## Behavior

- An exclusive Web Lock, `planner-workspace-writer-v1`, grants exactly one writer.
  Pending and waiting tabs cannot dispatch changes; their app controls are inert
  and a persistent notice explains why. Export stays accessible outside the inert
  region. Waiting tabs automatically take over only after the prior owner leaves.
- Ownership reloads the latest saved state and clears undo/redo before enabling
  edits. Storage-event refresh is read-only and is not used as an atomic lock.
- Debounce, initialization/repair, unreadable backups, pagehide/unmount, imports,
  and reset respect ownership. Pagehide flushes before releasing; BFCache pageshow
  reacquires and reloads. A late queued grant after cleanup cannot become writer.
- Unsupported or denied Web Locks leave the app read-only, with export. No
  localStorage lease fallback claims atomicity. Editing requires the real API in
  a suitable localhost/HTTPS context.
- Failed saves show a persistent accessible warning and current in-memory export.
  Startup read denial does not crash or blindly write fresh seed data. Reminder
  storage and permission errors are contained; a tab-local stamp prevents repeated
  notification spam if persisted stamps fail.
- Unreadable original bytes remain in place until explicit reset confirmation.
  Raw export remains available if the optional backup-key write fails. The error
  boundary offers the last in-memory snapshot and raw stored data; its reset
  acquires the same lock independently and refuses unsafe or failed removal.
- If saving fails while a page suspends, its unsaved snapshots remain available
  for export after restoration even though ownership reloads newer saved content.

## Verification

The unit suite covers exclusive grants, queued handover/reload, queued abort,
late grants after cleanup, missing/denied APIs, and locked or unavailable reset.
Provider integration covers rejected reader edits/preferences, stale-reader
unmount, writer unmount flush, pagehide and BFCache restoration, latest-state
reload, unsaved-copy retention, unsupported-API no-write behavior, raw reset
confirmation, startup storage denial, reader recovery-diagnostic refresh after
another tab resets/imports, and ancillary reminder-storage denial. A denied
reader refresh retains the last recoverable raw bytes; a later successful read
clears stale diagnostics without granting ownership or writing a snapshot.

The initial complete suite passed **817 tests across 37 files** (the original 803 plus
14 ownership/recovery/reminder cases), with zero lint warnings and a successful
production build. The reader-diagnostic follow-up adds one regression test;
its focused lease/provider run passes all 14 cases, lint and `git diff --check`.
The final integrated counts, actual Chromium/WebKit
two-tab results, themes/viewports, screenshots/traces, final SHA and CI status
belong to the root Phase 0 acceptance record; this document does not claim those
browser checks have already passed.

## Limits

Read-only tabs display a static snapshot with export and storage-event refresh;
their workspace navigation/editor controls are inert. The policy intentionally
does not offer independent browsing preferences or collaborative editing. Locks
coordinate this app version on one origin; older tabs or unrelated scripts that
ignore the protocol must be closed/reloaded. Memory-only changes still require
export before a real tab close, reload, or browser/process termination; storage
failure cannot be repaired by another local persistence write. No device sync,
background delivery, automatic merge, or physical-phone claim is introduced.
