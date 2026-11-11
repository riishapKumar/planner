# Transactional local persistence contract

The canonical workspace is IndexedDB. A native Web Lock by itself is insufficient:
Chromium was observed granting B ownership before B's localStorage cache received
A's successful write. The former recipient ignored the late event and saved OLD
over X. The original traces and intentionally failing regression remain in project
history; this protocol supplies the missing durable ownership witness.

## Storage and API seam

`createWorkspaceRepository` is independent of React and receives schema parsing,
seeding and browser-storage capabilities. `PlannerProvider` supplies schema-6
migration/normalization through `createPlannerRepository`. Its public seam is:

- `acquire({token,isCurrent,journalHint,allowLegacyInitialization})`: transactionally
  resolve a predecessor and open a session, or return a read-only recovery state.
- `read()`: canonical head and durable recovery copies, without claiming ownership. It may archive old interrupted/unknown evidence; it never changes the canonical head.
- `commit({session,sequence,expectedHeadRevision,wrapper})`: conditional transaction;
  resolve only on completion, reject aborts and ended/stale sessions.
- `checkpointSync(...)`: reserve/check the exact current exit snapshot while visible.
- `finishSync(...)`: write the final snapshot once, stop/close async work; no await
  during pagehide is part of the safety proof.
- `resolveInterrupted(...)`: explicit archive-before-resume decision.
- `archiveJournal(...)`, `archiveLegacy(...)`: preserve late/old-client data without
  making it canonical.
- `reset()`, `exportStored()`, `close()`: preserve raw recovery, avoid legacy
  resurrection and support emergency actions outside the provider.

Database `planner-workspaces`, store version 1, has three stores:

| Store | Record |
|---|---|
| `heads` | `{id:workspaceId,wrapper:{version:6,state},revision,generation,session:token|null}` |
| `sessions` | `{id:token,token,workspaceId,generation,baseRevision,savedSequence,status}` plus final/interrupted provenance |
| `recoveries` | unique ID, workspace ID, reason/kind, original raw bytes and/or canonical snapshot, session/head provenance |

The production caller must hold its live native lease for acquisition, mutation,
recovery decisions and reset; reads/exports do not require ownership.

The initial workspace ID is `local-default`. All journal scans/exports are scoped
to the exact encoded workspace prefix; another workspace does not become an orphan
or leak into this workspace's raw export. Only the default workspace migrates the
historical `planner_v1` source. Opaque repository revisions are concurrency tokens;
entity `updatedAt` timestamps are not.

A localStorage journal key is `planner_final_v1:<encodedWorkspaceId>:<token>`:

```js
{
  protocol: 1, final: false /* later written once as true */,
  workspaceId, token, generation, baseRevision, sequence,
  wrapper: { version: 6, state }
}
```

Active checkpoints may change this key while final is false. After successful
final:true it is immutable and this repository rejects further commits for that
token. A receiver accepts only matching session/workspace/generation/base revision,
a safe sequence at least as new as the saved sequence, and a valid canonical
wrapper. Request events, caches, elapsed time and absent keys are not witnesses.

## Handoff proof

1. A obtains the native lock and reads the canonical head in an IndexedDB
   transaction. It commits session A as OPEN **before** controls become editable.
   Acquisition cancellation either aborts that transaction or supplies an exact
   no-edit final checkpoint for a committed but unpublished session.
2. Every owned action projects synchronously once through the existing undoable
   reducer. Focused text is staged synchronously. Checkpoints, saves and exports
   materialize that combined snapshot. A delayed React effect cannot replace it.
3. Normal saves use compare-and-swap on the head revision and session. The session
   remains OPEN after a save because later keystrokes can still be uncommitted.
4. On navigation/unmount, A synchronously writes final:true with its newest
   snapshot/sequence, then stops async saves, closes IDB and releases the lock.
   No promise callback after freeze is required for this write.
5. B's native grant does not enable editing. If durable session A is still OPEN,
   B must see its validated final bytes. A stale cache/missing key/nonfinal
   checkpoint keeps B read-only. An exact storage-event payload can supply those
   bytes; the event itself never grants ownership.
6. B atomically consumes the final snapshot, marks A sealed, and commits OPEN
   session B. Only transaction completion plus a still-current native lease
   publishes edit permission. A late commit cannot overwrite B: its token/revision
   no longer matches and an ended token is locally rejected as well.
7. Only after that durable acknowledgement may A's final journal key be removed.
   If B never sees A and both documents disappear, B has never become an editor;
   the open fence and unique journal remain for the next document.

At the synthetic maximum safe generation the current session remains readable
and committable, but the next acquisition blocks before consuming/deleting its
journal. Explicit reset archives the original records and starts a valid counter
with new session tokens; overflow never publishes an invalid owner.

## Interrupted sessions and recovery

A crash or denied final write can leave an OPEN session without final proof.
There is no timeout takeover. The user may wait/reload or explicitly recover the
last durable head. Recovery archives the head, token and all available checkpoint
bytes before resuming. Both its durable head and a different valid checkpoint can
be exported separately. A later final journal from that interrupted session is
archived as a recovery copy and never replayed over current work. Unknown session
journals are likewise retained, not treated as canonical. Once a canonical head
exists, reads/acquisitions sweep the exact workspace journal prefix so copies
that arrived while every document was closed remain discoverable after restart.
The sweep is idempotent, ignores sealed/covered sessions and other workspaces,
and never promotes old content over the current head.

Unacknowledged startup renders a neutral shell, with no unrelated example plans
or fake saved-workspace export. Raw recovery remains accessible. Every workspace
modal/drawer is unmounted on permission loss, and recovery controls/toasts remain
outside the inert editing surface.

Reader restoration retains earlier focused/nontext snapshots when the current
head differs or cannot be validated/read. These in-memory candidates remain
separate from durable repository recovery rows. Epoch changes invalidate stale
editors; exports inside the drawer and outside inert controls include current
focused text. Memory-only emergency copies require export before destruction.

Reset acquires the same exclusive lock, including from ErrorBoundary. One IDB
transaction archives the current head and visible journal/legacy raw bytes, marks
old sessions interrupted, and creates a new canonical head. It does not clear IDB
and then fall back to an older localStorage mirror. Old journal tokens cannot
resurrect the reset workspace.

## Upgrade and failure boundaries

Close/reload old-protocol tabs before upgrading. If a new client waited on a
native owner but then finds no canonical IDB head, it refuses automatic legacy
initialization. Initial migration reads legacy bytes only inside the locked
transaction, retains their exact original raw form, and never deletes the source
key. Later old-client localStorage writes are recovery input, never canonical.
Missing IDB head plus same-workspace journals also blocks bootstrap; partial
site-data deletion is not a clean empty workspace.

Malformed/future canonical versions or protocol metadata, denied/blocked IDB,
version changes and unavailable coordination disable writes. Export covers already loaded memory and actually readable raw data; inaccessible IndexedDB bytes cannot be exported until access returns. No example-data backup substitutes for a missing snapshot.
No production IndexedDB polyfill or localStorage canonical fallback exists.
Checkpoint attempts while visible expose localStorage quota/denial early; retained
legacy bytes share that capacity. A completed save acknowledges only its captured
sequence, not newer focused input. If persistence fails, the warning/export remains;
working memory is not promised to survive browser/process termination.

IDB completion is an application-level commit acknowledgement. The repository
requests strict durability; the standard defines it as a hint, not an unconditional
power-loss guarantee. Browser eviction, manual site-data clearing, hostile
same-origin scripts and physical-device lifecycle behavior remain explicit
operational limits. See the [IndexedDB transaction specification](https://www.w3.org/TR/IndexedDB/#transaction-lifecycle)
and [browser lifecycle guidance](https://web.dev/articles/bfcache).

## Verification record

The old cache ordering is retained as an explicit two-order provider regression:
B cannot edit or write behind a missing final witness, then consumes X on exact
final delivery. Repository units cover transaction-success-then-abort, revision
and session rejection, missing/stale/future journals, interrupted/late recovery,
raw retention, reset, namespace isolation and startup cancellation. Independent
lifecycle probes have corresponding committed tests.

Scoped native-browser checks include focused title/description reload and immediate
navigation, real BFCache successful/failed-save/denied-reader recovery, single
writer transfer, persistent failure export, explicit reset and the stronger case
where B never receives A's final event before **both documents close** and a fresh
C restores X. Final combined unit/build/lint/browser/CI results are recorded in the
root readiness report; this document does not imply a physical-device pass or
unconditional crash safety.
