# Schedule and Gantt audit — November 10, 2026

> Historical audit scope: the results below describe the named audit source
> and schema-5 provider. The schema-6 transactional correction and current
> [entry gates](phase0-readiness.md) supersede its persistence/readiness status.

Baseline: `adcdb902cd3c945623af21e680b15c910b2b29ab`, in the isolated
`planner-audit-views` worktree. The initial browser reproductions were committed
as `2fdffcc` before the corresponding fixes. Browser contexts used deterministic
schema-5 fixtures and local Los Angeles dates.

## Confirmed defects and corrections

| Finding | Reproduction on the baseline | Correction |
| --- | --- | --- |
| Schedule loses focus when its task opener disappears | Tab to an overflow task, open it, then archive it. Chromium and WebKit leave focus outside the still-open modal. | Restore a surviving opener, a control in the remaining modal/list, or Today when the month becomes empty. Also handle dismissal after the `+more` opener itself disappears. |
| Gantt describes filtered tasks as having no dates | Search for unmatched text while the plan contains dated tasks. The empty view says to add dates and offers no filter recovery. Reproduced in both engines. | Distinguish filtered-out dated tasks from a genuinely undated plan and expose the existing Clear filters action. |
| Gantt loses focus after archiving an edited task | Tab to a task bar, open its editor and archive it. Both engines leave focus on the body after the opener is removed. | Capture the opener and restore a remaining task/timeline control, or the selected zoom control when no timeline remains. App passes the same editor-open signal already used by Schedule. |
| Escape does not cancel a Gantt mouse drag | Drag 44px at month zoom, press Escape, then release. Start/due dates change from February 13/29 to February 15/March 2 despite cancellation. Reproduced in both engines. | Register the active drag with the shared Escape stack, abort its synchronous drag ref, and suppress its generated click. |
| Inherited object properties collapse valid bucket IDs | A bucket named `constructor` starts collapsed without an explicit collapsed entry. Browser reproductions fail in both engines; component regressions also fail for `__proto__` and `toString`. | Use `Object.hasOwn` for collapsed-state reads and toggles. These are valid ID lookups; the fix does not change canonical IDs. |

The Schedule return paths also cover the phone agenda, removal of the final task,
and the disappearing overflow trigger. Gantt focus coverage includes archiving
the last matching task while a filter remains active. Task dates retain their
existing local `yyyy-MM-dd` contract. Schema, storage ownership and dependencies
stay unchanged.

## Existing local work preserved

The original checkout was inspected read-only on
`codex/schedule-picker-gantt-resize`. Its uncommitted month picker, DatePicker and
Gantt resize work remains there, with its existing server on port 5173 untouched.
That diff already includes Escape cancellation alongside its resize changes;
the narrow main-baseline cancellation fix is intentionally included here after
coordination, without copying the month picker or resize feature.

The local diff also contains tooltip positioning, date/zoom gesture invalidation,
and DatePicker popup/year-page focus changes. These were identified as overlapping
work rather than silently copied into this audit. Their integration and acceptance
remain with the active feature work.

The storage audit owns preservation of arbitrary canonical map keys. This view
audit's `constructor` browser case works independently of that change; component
tests additionally exercise `__proto__` and `toString` directly. Integration must
retain both the storage correction and this collapsed-state guard.

## Checks and evidence

The initial Schedule-focus and Gantt-empty-state browser run produced four
expected failures across Chromium/WebKit desktop light. Additional Escape and
constructor cases also failed in both engines before their fixes; the three
component ID cases failed before guarding inherited reads. Failure reports and
the added-case traces/screenshots are retained in the task's `work/audit-views/`.

A suspected sticky-column obstruction was investigated with real Tab navigation
to an old task outside the initial horizontal range and a browser hit test at the
focused bar's center. Both engines exposed the bar correctly; no layout correction
was needed. That scenario remains regression coverage.

Final local verification passed with retries disabled:

| Check | Result |
| --- | --- |
| Targeted unit/integration suites | 56 passed in three files |
| Targeted ESLint | Zero warnings/errors |
| Production build | Passed on Vite 6.4.5 |
| Combined Schedule/Gantt browser suites | 122 first-attempt passes, 14 declared input-mode skips; zero failures, retries or flaky cases |
| New audit browser cases within that combined run | 56/56 passed across all eight browser/theme/viewport projects; zero skips |

The combined run includes the existing leap-day/December-January Schedule journeys, filters,
overflow/nested Escape/focus return, Gantt alignment and compact controls, native
Enter/Space, mouse drag/pointer cancellation, editor date changes, completed text
contrast and Chromium touch panning. Both engines, both themes and desktop/phone
browser contexts are exercised. Phone checks are browser emulation; CDP touch
panning is Chromium-specific. New Escape cases use mouse/keyboard input in each
viewport context.

The 14 existing skips cover the Chromium-only CDP touch probe outside supported
phone projects, the standalone desktop drag journey in phone contexts, and
calendar overflow on phones where the agenda exposes every task. The new audit
cases add no skipped scenario. The final raw report and compact summary are
retained as `work/audit-views/final-view-results.json` and
`work/audit-views/final-view-summary.json` in the task workspace.

The isolated preview on port 4186 was stopped and port closure verified before handoff. The integration
owner runs the combined application gates; this focused audit is one part of that
verification.
