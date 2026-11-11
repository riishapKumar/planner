# Transactional local persistence contract

The canonical workspace is IndexedDB. A native Web Lock by itself is insufficient:
Chromium was observed granting B ownership before B's localStorage cache received
A's successful write. The former recipient ignored the late event and saved OLD
over X. The durable head and session checkpoints are now read and the successor
session claimed in one IndexedDB transaction; localStorage freshness is not the
handoff authority.

This documents the correction candidate after the review of `1c0893f`. Its
crash-recovery and retention changes supersede the earlier requirement for a
final localStorage journal on every handoff. Earlier test counts are historical;
current acceptance remains in [the entry-gate report](phase0-readiness.md).

## Storage and API seam

`createWorkspaceRepository` is independent of React and receives schema parsing,
seeding and browser-storage capabilities. `PlannerProvider` supplies schema-6
migration/normalization through `createPlannerRepository`. Its public seam is:

- `acquire({token,isCurrent,journalHint,allowLegacyInitialization})`: read the
  predecessor's durable data and atomically open the next session, or return
  read-only recovery when canonical/ownership records cannot be validated.
- `read()`: read the canonical head and available recovery copies without
  ownership; archive late/unknown journals without promoting them.
- `commit({session,sequence,expectedHeadRevision,wrapper})`: conditionally save
  the canonical head; acknowledge only transaction completion.
- `checkpoint({session,sequence,wrapper})`: asynchronously acknowledge a
  draft-aware checkpoint in the current IndexedDB session.
- `checkpointSync(...)`: an optional localStorage bridge API; the provider
  does not serialize or write the workspace there for each input event.
- `finishSync(...)`: attempt one fresh optional immutable exit journal, abort
  unfinished transactions and close IndexedDB before releasing ownership. It
  starts no new database checkpoint/save and returns `pending:null`;
  lifecycle release has no asynchronous final-save promise to await.
- `resolveInterrupted(...)`, `archiveJournal(...)`, `archiveLegacy(...)`:
  preserve explicit recovery decisions and old-client data without replaying
  late content over the current head.
- `dismissRecovery(id)`: transactionally replace a recovery row with a compact
  dismissal record; completion precedes removal from the UI.
- `reset()`, `exportStored()`, `close()`: preserve readable evidence, avoid
  legacy resurrection and support emergency actions outside the provider.

Database `planner-workspaces`, store version **1**, still has three stores.
Ordinary workspace and plan exports remain schema **6**; no canonical field or
backup format changes for these corrections.

| Store | Record |
|---|---|
| `heads` | `{id:workspaceId,wrapper:{version:6,state},revision,generation,session:token|null}` |
| `sessions` | `{id:token,token,workspaceId,generation,baseRevision,savedSequence,status,checkpoint:{sequence,wrapper}}` while active; compact provenance after ending |
| `recoveries` | workspace-scoped ID, reason/kind, original raw bytes and/or canonical snapshot, source provenance; compact dismissal records omit payloads |

The production caller holds its live native lease for acquisition, mutation,
recovery decisions and reset. Reading/exporting and dismissing a separate recovery
copy do not grant ownership or change the canonical head.

The initial workspace ID is `local-default`. Journal scans, cleanup, exports and
retention are scoped to the exact workspace. Only the default workspace migrates
`planner_v1`. Revisions/session IDs are opaque concurrency tokens, not
`updatedAt` timestamps. `createWorkspaceToken` uses native `crypto.randomUUID`
when available and otherwise secure `crypto.getRandomValues`; the latter also
works on plain HTTP. This prevents startup crashes without granting edit permission
on an insecure origin or replacing Web Locks with weaker coordination.

An optional localStorage exit bridge uses
`planner_final_v1:<encodedWorkspaceId>:<token>`:

```js
{
  protocol: 1, final: true,
  workspaceId, token, generation, baseRevision, sequence,
  wrapper: { version: 6, state }
}
```

A successful final write is immutable for that repository session. The receiver
requires matching workspace/token/generation/base revision, a valid canonical
wrapper, and a safe sequence at least as new as the predecessor's saved sequence.
It uses the bridge only when its sequence is **strictly newer** than both the
saved head and chosen valid IndexedDB checkpoint. Equal-sequence content never
replaces the already acknowledged canonical head. Events, stale caches, absent
keys and timeouts do not establish ownership.

## Handoff and lifecycle

1. A obtains the native lock. One IndexedDB transaction creates OPEN session A
   with an initial checkpoint before controls become editable.
2. Owned actions project once through the undoable reducer; focused input stages
   synchronously. The provider coalesces an input burst into a checkpoint and
   keeps only one checkpoint in flight. If newer input arrives, it schedules the
   latest snapshot after that transaction settles. Intermediate queued snapshots
   are not each serialized into localStorage.
3. Canonical saves use the expected revision/session/generation and acknowledge
   only their captured sequence. Checkpoints use the same live session fence and
   cannot move its durable checkpoint backward. A successful older save does not
   acknowledge newer input.
4. On visibility becoming hidden, pagehide or unmount, A captures its newest
   draft-aware projection. `finishSync` first attempts the optional synchronous
   localStorage final bridge, then aborts unfinished IDB transactions and closes
   the database before native release. Previously committed data is unchanged;
   release starts no new IDB checkpoint/save. Active saves/checkpoints must be
   acknowledged before lifecycle release to be relied on without the bridge.
   Repeated hidden/pagehide/unmount notifications finalize only once. No awaited
   callback after freeze is required.
5. After native grant, B reads the predecessor and head in its acquisition
   transaction. The canonical head wins at `savedSequence`; a valid durable
   checkpoint with a greater sequence wins next; a validated final bridge may
   win only at a still greater sequence. Invalid checkpoint/bridge evidence is
   kept separately when relevant; a readable saved head remains usable.
6. In that same transaction B seals A, consumes the chosen content into the head,
   and opens its own fenced session. Only transaction completion and a current
   native lease publish edit permission. A's stale/later calls cannot overwrite
   B's session or revision. An existing IDB write serializes with acquisition;
   localStorage cache order cannot roll back acknowledged IDB content.
7. A visible tab or actual BFCache restoration reacquires through this protocol,
   with a fresh session token for each bootstrap, including after reset. Its
   earlier editors are invalidated. A hidden tab stays non-editable until reacquired.

Chrome's [Page Lifecycle API guidance](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
recommends closing IndexedDB connections and releasing Web Locks before a page
freezes, when callbacks may stop running and resources can obstruct other tabs
or BFCache eligibility. This implementation closes those resources during release;
it does not depend on a new asynchronous save completing while the page freezes.
Real BFCache restoration remains a required regression gate, not an assumed
consequence of calling close.

At the maximum safe generation, acquisition blocks before consuming evidence or
publishing an invalid owner. Explicit reset starts valid counters with new tokens.

## Crash recovery and earlier copies

A renderer killed without lifecycle events no longer requires a final journal or
a manual recovery click. Once its native lock is released, the next owner
automatically restores the newest validated, acknowledged IndexedDB checkpoint
or saved head, optionally supplemented by a strictly newer valid exit bridge.
Unreadable/future canonical or invalid ownership records still fail closed with
readable exports and an explicit recovery/reset path; time does not waive checks.

Late or unknown journals are archived separately and never replayed over newer
work. Reads/acquisitions sweep the workspace prefix, including journals that
arrived while documents were closed. After a consume/archive transaction
acknowledges the bytes, cleanup removes a journal only if the current key still
contains the exact captured raw string. A concurrently changed value is retained.
The original legacy `planner_v1` key is kept intact.

The UI groups equivalent archived snapshots, suppresses copies with content
identical to the current workspace, and labels memory-only copies. Export is the
primary action. An unexported copy requires explicit confirmation before dismissal;
after a download starts it can be dismissed directly. Durable dismissal is
acknowledged before removal, survives reload and stores no full snapshot in its
tombstone. Failed dismissal retains the copy for retry. This is a local history,
not an unlimited backup service:

- At most **10 active recovery rows** are retained per workspace.
- At most **20 ended session rows**, with full checkpoints/journal payloads
  removed, are retained in addition to the current open session.
- At most **100 compact dismissal records** are retained per workspace.
- Maintenance automatically prunes oldest excess history. Grouped UI copies
  need not correspond one-to-one with rows. Export important copies before
  dismissing them or accumulating more history; retention is not indefinite.

Unacknowledged startup renders a neutral shell, with no example-data backup
substituting for unreadable user content. Overlays unmount on permission loss;
recovery controls remain outside the inert workspace. In-memory conflicts retain
focused text but require export before destruction.

Reset uses the same exclusive lock, including from ErrorBoundary. One transaction
archives the old head and readable checkpoint/journal/legacy bytes, interrupts
the old session and creates a fresh normalized head. The provider starts a new
token after reset. Initial seed/reset data is normalized before persistence,
avoiding a changed-on-reload example snapshot being shown as an earlier copy.
Old tokens or later legacy writes cannot resurrect a reset workspace.

## Upgrade and failure boundaries

Close/reload old-protocol tabs before upgrading. Schema-1–5 data migrates to schema
6 under the native lock, retaining original readable legacy bytes. A client that
waited for an old owner but finds no canonical head refuses automatic legacy
initialization. Missing head plus same-workspace journals also blocks bootstrap;
partial deletion is not an empty workspace.

Denied/blocked IndexedDB, version changes, malformed/future canonical records and
unavailable coordination disable writes. Only loaded memory and actually readable
raw data can be exported; inaccessible database bytes require restored access.
Plain-HTTP non-localhost access remains read-only with reachable exports.
No production IDB polyfill, localStorage canonical fallback, authentication or
backend is added.

Retained legacy bytes can exhaust localStorage even when IndexedDB has capacity.
Failure of the **optional** exit bridge alone is not a save-failure alert and does
not force manual recovery. A failed IndexedDB checkpoint/save does show the
saving warning and export. The remaining loss window is input not yet acknowledged
by either the canonical save or a durable session checkpoint when the tab hides,
navigates, closes or crashes, if no usable optional final bridge exists. Release
aborts unfinished database work rather than assuming a last save can complete
during freezing. Coalesced active checkpoints reduce that window but do not
eliminate it; it is not limited to unclean renderer termination or phone kills.

IDB completion is an application-level acknowledgement. Strict durability is a
browser hint, not an unconditional power-loss guarantee. Browser eviction,
site-data clearing, same-origin scripts and physical-device lifecycle behavior
remain explicit limits. See the [IndexedDB transaction specification](https://www.w3.org/TR/IndexedDB/#transaction-lifecycle)
and [browser lifecycle guidance](https://web.dev/articles/bfcache).

## Verification scope

An intermediate correction that started a new IDB transaction during release
failed native BFCache restoration. Those failed runs remain evidence, not new
applicability skips. Native probes of the no-new-lifecycle-write path are scoped
supporting evidence; they do not replace the complete integrated gates below.

Prior candidate results and the original cache-order reproduction remain
historical evidence. The revised regression gates must prove automatic recovery
after real renderer termination, newer checkpoint versus saved-head ordering,
stale/equal/newer final bridges, hidden/visible and BFCache lifecycle, aborts,
large workspaces with exhausted optional bridge capacity, durable dismissal,
bounded history, reset normalization and plain-HTTP read-only exports. The
[current entry-gate report](phase0-readiness.md) owns actual local/CI counts,
review, explicit merge approval and resulting-main verification. This contract
does not itself claim those gates or physical-device tests have passed.
