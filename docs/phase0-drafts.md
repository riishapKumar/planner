# Final Phase 0 correction — focused task text

> Historical note — 2026-11-10: this preserves the original focused-text
> correction and measured passes. Its freshness/no-stale-replay statements were
> not verified against the Chromium cache/grant race subsequently confirmed at
> `eb6deb15`. [AUD-COH-01](phase0-audit.md#aud-coh-01--storage-cache-coherence)
> remains P1 OPEN and blocks merging draft PR #19; no coherence fix is delivered.
> The actual wrapper stays `{version, state}`, canonical/export schema remains 5,
> and the tab-memory recovery limits still apply.

Base: `0a2e24e`. The failing real-browser regressions were committed first as
`35ac9d4c83e9e89a5684376a3848e77e61d1933a` on the final-integration branch.
At that base, Chromium and WebKit desktop/light each failed title and description
reload cases: focus remained in the input for 650 ms (longer than the 300 ms
save debounce), but reload restored `Acceptance task 1` / `Description 1`.
This contradicts any earlier implication that the generic lifecycle flush also
protected local TaskDetail drafts. It only captured reducer-committed state.

## Correction

Input changes synchronously stage title/description in a provider-held overlay.
Every owned save, export and lifecycle flush derives a canonical workspace
snapshot containing those values before the ownership lock is released. The
pagehide path does not wait for a React render or reducer dispatch. A blur/Enter/
close commits one grouped history entry; the overlay remains until the committed
state acknowledges it. Typing does not add one history entry per character.

Undo/redo, imports and deletion cannot leave an old overlay active over the
result. A field conflict preserves current canonical content and retains the old
draft separately for export. Release candidates survive in tab memory even after
a successful save: if another owner changes a touched field before restoration,
the newer saved value is loaded and the old focused text remains recoverable.
No stale draft is replayed into the new owner's workspace.

A follow-up closes the read-only recovery-access gap: storage refresh and a
BFCache pageshow compare retained successful-release candidates before ownership
is available, making a conflicting copy exportable while the other writer is
still open. A matching candidate stays pending for later writes; final ownership
loads settle it. Provider regressions cover both refresh paths and verify no
reader write or stale replay.

Reader restoration also exposes retained copies if storage access is denied or
the current bytes cannot be read/validated. It does not need to establish a
conflict first: the previous focused text stays exportable while the other owner
is active, with no canonical replacement, write, or stale replay. Dedicated
regressions verify both failure modes and the recovered export's actual text.

The current-workspace export uses the draft-aware snapshot in the toolbar,
failure banners and editor. The editor has its own persistent save-failure
warning/export so phone users can reach it. ErrorBoundary's existing emergency
export receives the staged snapshot too. A real Chromium 390×844 probe also
showed an opaque cached editor painting over the read-only banner after release
(editor 390×844 at 0,0; banner 390×113 at 0,0). Losing edit permission now closes
that drawer after synchronous capture, keeping read-only status/export readable.

## Verification and limits

The initial implementation passed all **858 unit/integration tests in 41 files**,
including 15 new focused-text cases, plus zero-warning lint and a production
build. The new cases cover direct snapshot capture, dispatch/commit timing,
grouped undo/redo, import, successful and failed release, stale staging, conflict
copies, and failed-save export containing both text fields. The root-authored
focused browser file also passes **12/12 first-attempt cases**, retries disabled,
in Chromium and WebKit desktop/light: both fields reload without blur, both
survive immediate navigation/back, failure export includes both fields, and
typing remains one undo/redo group. This targeted run uses browser emulation;
it does not establish actual BFCache restoration or physical-device coverage.
The root acceptance
record supplies final Chromium/WebKit, real navigation/BFCache, phone/theme and
CI results for the combined integration head; these are not inferred from jsdom.

Schema remains **5**. Only existing canonical task title/description/updatedAt
fields are persisted; no journal or draft metadata enters backups. Recovery
candidates/copies are tab-memory state and require export before real reload,
tab close or process termination. They are not cloud sync or guaranteed durable
recovery. Exclusive ownership and the secure-context requirement remain intact.
