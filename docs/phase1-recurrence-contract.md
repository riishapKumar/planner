# Durable recurrence processing

This correction closes AUD-REC-01 for schema-6 occurrences. A task evaluates
its repeat rule once. Manually reopening and completing that same task does
not create another successor, even if the generated successor has been edited,
archived, moved or deleted.

## Canonical contract

Each task has a boolean `recurrenceProcessed`:

- New tasks and newly generated occurrences start `false`.
- Completing a task with an active daily, weekly or monthly recurrence sets
  the original to `true`. This also happens when the repeat end condition
  prevents a successor. The marker means the rule was evaluated, rather than
  proving a child currently exists.
- Reopening, changing dates or repeat/end rules, disabling and re-enabling
  recurrence, and archiving never clear the marker. Edits apply only to that
  occurrence; they never rewrite a successor.
- A non-recurring completion does not consume future recurrence eligibility.
- Undo reverses the original completion, marker and generated task together.
  Redo restores them. Ordinary reopen is distinct from Undo.
- Explicit **Duplicate task** resets only this marker. Existing duplication
  behavior, including copied completion/checklist values, stays intact. Reopen
  a completed copy before completing it as a fresh occurrence.
- Whole-workspace backups and schema-6 plan transfers preserve the marker.
  Plan import still creates independent entity IDs; it does not restart
  already processed occurrences or invent parent/successor relationships.

No title/date matching, historical deduplication, series ID, successor pointer
or hidden marker reset is used. A distinct same-title/same-date task remains a
valid independent task. Deleting a successor does not authorize recreating it
by reclosing its original. Starting again is an explicit duplicate/new-task
operation.

Existing monthly day-of-month anchoring, repeat end counts, local calendar
dates, fresh successor checklists and cleared successor meetings are preserved.
Both single and bulk completion use the same pure recurrence utility. A
completion that needs generation rejects a missing/empty/colliding successor
ID without completing or consuming the original; unrelated records are never
overwritten. Bulk completion applies safe own data properties, including a
legal `__proto__` ID. These are reducer boundary regressions, not claims of a
reproduced random-ID collision in the normal UI.

## Schema 5 to 6

The canonical/export schema advances to **6** because old readers discard this
field and could generate duplicate successors after reopening an occurrence.
The v5 migration runs after the existing v1-to-v5 chain:

- Completed legacy tasks with a valid recurrence become processed.
- All other legacy tasks become unprocessed. A v5 property with this name was
  unknown and is not trusted as canonical data.
- Schema-6 normalization preserves explicit booleans. For missing/malformed
  values it conservatively processes completed recurring tasks and otherwise
  supplies `false`.
- Older plan bundles receive the same consumption migration before existing
  identity/reference normalization. Schema-6 imports preserve the value.

Legacy generated relationships cannot be reconstructed reliably. In
particular, an original that had already been manually reopened before this
migration is indistinguishable from a task that has never completed. It becomes
unprocessed and can generate once after migration. Existing duplicate tasks
remain untouched; this correction does not claim historical deduplication.

## Implementation and verification

`src/utils/recurrence.js` owns recurrence calculation, completion patches and
the conservative legacy migration. The reducer calls it for single and bulk
completion. `TaskDetail` explains the processed state and reports completion
without claiming a successor when the repeat rule is exhausted/consumed.

Tests first reproduced six reducer/migration failures on the 9f2fc05 baseline.
A real Chromium regression also reproduced the extra successor after an
independently edited successor: the board had two original-title tasks when
only one should remain. Its trace is preserved in projectless work under
`recurrence-before-fix-direct`.

Targeted reducer/normalization/transfer suites passed 363 checks. The broader
non-storage unit slice passed **954 tests in 46 files**, and the full lint check
passed with zero warnings. Storage ownership, recovery, task-editor draft and
handoff provider test files remain assigned to the persistence migration; they
were excluded from this isolated broader run. Pure task-draft/history tests
were included. Three browser
journeys cover reopen/recomplete, edited and deleted successors, reload,
atomic Undo, explicit duplicate and exhausted-rule messaging. All **24** cases
passed on first attempts with zero skips/retries across Chromium and WebKit,
light/dark, desktop/phone. Phone coverage uses browser emulation.

An initial browser run exposed a test-readiness issue: Undo was checked against
the initial legacy storage bytes before the first completion's debounce had
saved. The test now waits for the observable six-task saved snapshot before
Undo, then waits for the saved five-task result. No sleep/retry/skip was added.

This isolated recurrence verification still used the old localStorage provider
with the uncommitted schema-6 reducer/migration patch. It does not verify the
new IndexedDB ownership/persistence boundary. Integrated repository/browser
gates must rerun these journeys using the shared `readStoredWorkspace` helper.
