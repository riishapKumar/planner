# Phase 0 UI audit — 10 November 2026

> Historical audit scope: the results below describe the named audit source
> and schema-5 provider. The schema-6 transactional correction and current
> [entry gates](phase0-readiness.md) supersede its persistence/readiness status.

This audit started from main `adcdb902cd3c945623af21e680b15c910b2b29ab` in
an isolated worktree. It covers Board selection and bulk actions, navigation,
header menus, My Tasks, management panels, and keyboard overlay behavior. It is
one part of the broader audit; it does not replace storage, editor, timeline,
or integration acceptance evidence.

## Reproduced findings and bounded corrections

| ID | Severity | Reproduction and impact | Correction |
| --- | --- | --- | --- |
| UI-01 | P3 | In a fresh 390px emulated touch context, the card selection button has opacity `0` before hover/focus. Tapping its known location **does** select the task. This establishes a discoverability gap, not an inability to select. | Show the selection affordance when hover is unavailable; retain desktop hover/focus behavior. |
| UI-02 | P2 | At 320px, select two tasks by touch. The bulk Complete button starts at `x = -29.484375px`, and other controls extend beyond the viewport. | Bound the bulk bar to the viewport and wrap its controls on narrow screens. Complete and Undo remain usable. |
| UI-03 | P2 | Header More options remains open after Escape. Opening Labels from that menu and closing the dialog also loses the stable return focus because the clicked menu item has unmounted. | Register the menu on the shared Escape stack and return focus to More options when dismissing it or opening another surface. |
| UI-04 | P2 | Escape leaves the phone navigation drawer open. Resizing an open drawer from 390px to 1440px leaves modal semantics and a focus trap after its close control is hidden. WebKit touch also does not implicitly focus the menu trigger, so generic restoration initially returned to body. | Close the drawer with Escape or when crossing into the desktop sidebar breakpoint. Focus the trigger before opening, so closing restores it in both tested engines. |
| UI-05 | P2 | With 25 completed tasks, My Tasks displays only the first 20, with no continuation control. The oldest fixture task cannot be opened from that view. | Keep the full completed result set and expose it in batches of 20, with the full section count and a remaining count. |
| UI-06 | P3 | A global search with no matches in My Tasks reports “No tasks yet” even though tasks exist. | Distinguish no matches from an empty workspace and provide Clear filters. |
| UI-07 | P2 | Focus the Label name field in the Labels dialog and press Ctrl+/. Focus moves to the background global search. | Suppress the header search shortcut while the shared overlay stack is active. Ordinary Board Ctrl+/ continues to focus search. |
| UI-08 | P2 | Board filters ignore Escape. The mobile Board options menu also lacks shared Escape handling. | Register these surfaces on the overlay stack and restore their triggers. Nested datepicker Escape closes only that picker; the next Escape closes filters. |
| UI-09 | P3 | At 768px in emulated touch, Labels, Priorities, and Team Members edit/delete groups are hidden by the desktop hover rule. Tapping known edit locations still opens the respective form. | Apply the hidden desktop state only when hover is available. Touch edit actions stay visible at the tablet width. |

The shortcut guard depends on the shared `hasActiveOverlay()` helper introduced
by the accompanying App keyboard correction. Shortcut help now explains that
workspace commands apply outside open panels, pickers, menus, and dialogs.

## Verification

`e2e/audit-ui.spec.js` exercises the reproduced behaviors using production
builds, actual browser keyboard events, and touchscreen `tap()` calls in touch
projects. The matrix includes Chromium and WebKit, light and dark themes,
1440px desktop and 390px phone contexts, plus explicit 320px bulk-action,
768px tablet-management, and 390→1440px breakpoint checks. Inapplicable input
mode cases are skipped explicitly.

Final local results on 10 November 2026:

- Browser matrix: **68 passed, 20 explicitly skipped**, no retries or failures.
- Targeted App flows, accessibility, and Escape-stack unit suites: **53 passed**
  across three files.
- ESLint: passed with zero warnings. Production build completed as part of the
  browser run. `git diff --check` passed.

The 20 skips are input-mode exclusions: touch-only checks and the mobile drawer
do not run in desktop contexts, while the desktop resize journey does not run
in phone contexts. The isolated preview used port 4187 and was stopped after
verification. Integration and main-branch gates remain owned by the broader
audit; these results do not claim a complete product acceptance run.

The completed-task fixture uses distinct update timestamps so the oldest task
is deterministically outside the first 20. Management action visibility is
measured after the dialog entry animation settles, including ancestor opacity.
The first attempt sampled transient dialog opacity in Chromium; that test
measurement was corrected before the final matrix. WebKit's missing tap focus
was a separate reproduced behavior corrected in the menu trigger.

## Limits and observations without a confirmed failure

All touch evidence here uses browser touch emulation. No physical phone/tablet
was tested, and no claim is made about native screen readers, every viewport,
or universal accessibility. Existing archive/restore, command palette, and
management flows were inspected alongside existing coverage; this bounded
change does not redesign those surfaces.

Board's per-plan export calls `buildPlanBundle(state, currentPlanId)`. This is
an inspection concern only: the current drawer backdrop and focus trap force
the focused editor to close or blur before a person can reach that Board
action. No real keyboard or pointer route exporting an uncommitted focused
draft through that control was reproduced, so it remains unchanged. Bundle
membership and import-validation findings belong to the separate transfer audit.

The historical UX-02 follow-up is now partially resolved by emulated-touch
evidence and these corrections. Physical-device verification remains a
separate check; touch selection was never proven impossible.
