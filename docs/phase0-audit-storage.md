# Phase 0 data-safety audit — 2026-11-10

> Historical audit scope: the results below describe the named audit source
> and schema-5 provider. The schema-6 transactional correction and current
> [entry gates](phase0-readiness.md) supersede its persistence/readiness status.

Base: `adcdb902cd3c945623af21e680b15c910b2b29ab`, isolated
`planner-audit-storage` worktree. The original checkout, its running 5173 server,
all other worktrees and untracked edits were preserved. No dependency or global
installation changes were made. Canonical schema remains **5**.

## Reproduced and corrected

| Finding | Severity / evidence | Correction |
| --- | --- | --- |
| Per-plan export omitted meeting-only attendees and custom priority metadata; import retained old meeting-attendee IDs | P1 transfer data loss. Regression bundle lost its attendee and priority semantics; real Chromium export/import assertions failed at the unchanged base | Export referenced attendees/priorities, copy them independently, and rewire all references; merge imported priorities without replacing existing configuration |
| Structurally accepted malformed plan fields bypassed canonical repair | P2 workflow crash. A string `assigneeIds` caused an unhandled `.map is not a function` during actual file import; bad member/checklist fields could also reach controls | Normalize only the incoming plan before ID remapping/merge. Reject duplicate entity IDs and non-integer versions before import; keep legacy files supported |
| Own `__proto__` identities disappeared from JSON maps, including during old migration stages | P2 recovery data loss on adversarial/hand-edited backups. Six slice regressions and four migration-chain regressions failed before correction. Preserving the plan also exposed a statistics grouping crash | Define own records without invoking the inherited setter; use safe migration map construction and statistics dictionaries. No global prototype-pollution claim is made |
| Undoing a newly created member/label/priority left its active filter pointing to a missing entity | P2 filtering workflow defect. Three history regressions retained `['added']` after that entity was undone | Retain current navigation/filter choices while dropping only references absent from restored content |

Meaningful failing tests preceded each correction. The baseline browser run used
an archived, unmodified copy of the base commit on isolated port 4185: all three
new transfer journeys failed, with screenshots/traces and JSON retained in the
projectless work directory. After the fix, **24/24** transfer journeys passed
without retries or skips across Chromium/WebKit, both themes, desktop 1440px and
emulated phone 390px. They verify actual downloads, attendee/priority controls,
reload persistence, and malformed file import followed by member search with no
unexpected application errors.

A first after-fix run used a wrong harness role (`textbox` for the existing
member-search `combobox`); it was interrupted, the selector corrected, and the
complete 24-case run then passed. That harness correction is not a product flake
or a successful automatic retry. Input-mode emulation does not establish
physical-phone coverage or universal bug absence.

Targeted model, migration, history and transfer tests passed 373 cases before
the final compatibility additions. The complete owned-worktree suite then passed
**890 tests / 44 files** with `--maxWorkers=2`; lint has zero warnings, build and
`git diff --check` pass. An earlier fully concurrent 888-case run had one existing
focused-text typing test exceed its 5000 ms limit while other browser/agent work
was active (887 passed); no product assertion failed. Its outcome is retained,
not described as a clean first attempt. The bounded-worker full rerun passed
without test timeout changes. Final combined-branch gates remain the root's
responsibility. Existing ownership/draft-history and recurrence
coverage was retained. Focused text uses the provider snapshot contract; an
inspection-only bare-state Board export concern was passed to the UI audit
owner for an actual reachable interaction before it is classified as a defect.

## DEP-02 applicability update

The Nov 10 fresh install reports no audit findings without lockfile changes.
This has an upstream explanation: the
[reviewed advisory GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249),
updated **2026-11-04**, now scopes affected versions to `>=7.0.0, <11.0.1`.
The unchanged lockfile and installed tree use minimatch **3.1.5**, outside that
corrected range. The
[maintainer's primary advisory](https://github.com/isaacs/minimatch/security/advisories/GHSA-g3hv-75wg-m249)
describes the 10.2.6 `optimizationLevel >= 2` path.

DEP-02's original applicability investigation can therefore close based on the
corrected upstream range, with its historical seven moderate findings retained
as evidence. No application patch, forced override, lint downgrade or universal
security guarantee is implied by the current zero count. The final audit still
must record its actual current production and full-audit results.

## Scope limits

This audit is a bounded set of adversarial flows, not proof of “no bugs.” Meeting
calendar-export concerns were independently reproduced and handed to the root
developer, who owns their fixes and browser checks. Recurrence recompletion and
cross-field editor synchronization were shared as inspection candidates for the
root's completion/editor audit, not declared fixed by this increment.
