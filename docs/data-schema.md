# Planner data schema

How the app persists state, what shape it guarantees, and what happens when that
shape is violated.

Source of truth: [`src/context/normalize.js`](../src/context/normalize.js) and
[`src/context/PlannerContext.jsx`](../src/context/PlannerContext.jsx), and
[`src/utils/workspaceRepository.js`](../src/utils/workspaceRepository.js).

---

## Storage wrapper

**Current canonical schema version: `6`.** Workspace backups still contain only:

```jsonc
{
  "version": 6,
  "state": { /* the slices below */ }
}
```

The canonical local authority is IndexedDB database `planner-workspaces`, backing
store version **1**. Its `heads` store holds this wrapper plus an opaque head
revision, generation and durable writer-session token. `sessions` records the
handoff fence and active `{sequence,wrapper}` checkpoint; `recoveries` retains
bounded archived snapshots/original bytes and compact dismissal records.
The current workspace ID is `local-default`. These protocol records are not task
fields and do not appear in ordinary workspace/plan exports.

`localStorage.planner_v1` is a **read-only legacy migration source**, not a mirror
or current head. Initial migration reads it under the exclusive lock and saves
its exact bytes in the same transaction that creates the canonical head. The
original key remains intact, including after reset. Older
`planner_v1_backup_unreadable` bytes remain legacy recovery data.

`planner_final_v1:<encodedWorkspaceId>:<sessionToken>` is an optional synchronous
lifecycle bridge. One `final:true` write ends that repository session and makes
its payload immutable. The successor reads the saved head and durable session
checkpoint in its acquisition transaction; only a validated bridge with a
strictly newer sequence can supplement them. Missing/stale localStorage bytes
do not block automatic recovery from readable acknowledged IndexedDB content.
Active input checkpoints now use IndexedDB, not per-keystroke localStorage JSON.
These are protocol metadata changes within backing store version 1; schema-6
workspace/plan backup fields are unchanged.

`planner_workspace_notice_v1` only invalidates readers. Reminder settings use
`planner_reminders` and `planner_reminded_on`; neither participates in workspace
ownership. Full protocol, recovery and failure boundaries:
[Phase 1 persistence contract](phase1-persistence.md).

---

## Top-level slices

| Key | Type | Notes |
|---|---|---|
| `plans` | id-keyed object | |
| `buckets` | id-keyed object | belong to a plan |
| `tasks` | id-keyed object | belong to a bucket |
| `members` | id-keyed object | assignees / meeting attendees |
| `labels` | id-keyed object | |
| `priorities` | id-keyed object | user-customizable; never empty |
| `filters` | object | active board filters |
| `currentPlanId` | `string \| null` | |
| `currentView` | string | `board \| gantt \| schedule \| mytasks \| archived` |
| `darkMode` | boolean | |
| `sidebarCollapsed` | boolean | |

Undo/redo history is **not** persisted — it is in-memory only.

---

## Canonical entity shapes

### Identity rule

For every id-keyed slice, **the map key is the canonical identity.** A record's
internal `id` is a copy, and when the two disagree the `id` is rewritten to match
the key. This matters because every reducer case looks entities up by key: a
record whose `id` differs renders through `Object.values()` but can never be
updated or deleted.

JSON keys such as `__proto__` are also data. Normalization and older migrations
define them as own records rather than invoking inherited object setters.
Their tasks and references remain recoverable through JSON reload; grouping
statistics likewise use dictionaries without inherited entries.

### Plan

```js
{ id, name, description?, color, archived: boolean, createdAt: ISO, recovered?: true }
```

### Bucket

```js
{ id, planId, name, color, order: number, recovered?: true }
```

### Task

```js
{
  id, planId, bucketId,
  title: string,
  description: string,
  priority: string,                    // → priorities key
  startDate: 'yyyy-MM-dd' | null,
  dueDate:   'yyyy-MM-dd' | null,
  assigneeIds: string[],               // → members keys, unique
  labelIds:    string[],               // → labels keys, unique
  checklist:  [{ id, text, completed }],
  notesList:  [{ id, text, authorName, createdAt, updatedAt }],
  recurrence:    null | 'daily' | 'weekly' | 'monthly',
  recurrenceEnd: null | { type: 'after', remaining: number } | { type: 'on', date: 'yyyy-MM-dd' },
  recurrenceAnchor?: { start: number|null, due: number|null },  // set once a monthly series advances
  recurrenceProcessed: boolean,       // this occurrence already evaluated its rule
  meeting: null | Meeting,
  completed: boolean,
  archived:  boolean,
  order: number,
  createdAt: ISO,
  updatedAt: ISO,
}
```

An occurrence evaluates its recurrence rule once. Completion sets
`recurrenceProcessed:true` even when its end condition produces no successor.
Reopening, editing dates/rules or disabling/re-enabling recurrence does not clear
it; a generated successor starts false. v1–v5 migration conservatively marks a
completed recurring occurrence processed, without guessing predecessor links.
Explicit v6 false values remain false, including intentionally duplicated tasks.
See [the recurrence contract](phase1-recurrence-contract.md).

### Meeting

```js
{
  id,
  provider: 'teams',                   // provider seam; see src/utils/meetings/providers.js
  subject: string,
  start: 'yyyy-MM-ddTHH:mm' | null,    // LOCAL wall time, no offset; null = date not recovered
  durationMinutes: number,             // >= 1
  joinUrl: string | null,
  attendeeIds: string[],               // → members keys, unique
  createdAt: ISO,
  updatedAt: ISO,
}
```

`start` is deliberately local wall time. The UTC offset is resolved only at the
outbound boundary (the Outlook compose URL); the `.ics` export is the one place
that writes UTC, because that file travels to other people and time zones.

### Member / Label / Priority

```js
member   { id, name, email: string | null, color }
label    { id, name, color }
priority { id, name, color, order: number }
```

`email` is `null` when absent or unusable; members without one cannot be added as
meeting attendees and the UI says so rather than silently dropping them.

### Filters

```js
{
  search: string,
  priorities: string[],
  assigneeIds: (string | null)[],      // null is meaningful: the "Unassigned" filter
  labelIds: string[],
  dueDateStart: 'yyyy-MM-dd' | null,
  dueDateEnd:   'yyyy-MM-dd' | null,
  completionStatus: 'all' | 'completed' | 'incomplete',
}
```

---

## Foreign keys

| From | Field | To |
|---|---|---|
| bucket | `planId` | plans |
| task | `bucketId` | buckets |
| task | `planId` | plans — **derived from the bucket** |
| task | `assigneeIds[]` | members |
| task | `labelIds[]` | labels |
| task | `priority` | priorities |
| task | `meeting.attendeeIds[]` | members |
| state | `currentPlanId` | plans |
| filters | `assigneeIds[]`, `labelIds[]`, `priorities[]` | members / labels / priorities |

A task's plan is taken from its bucket, not from its own `planId`. If the two
disagree the bucket wins, so a task can never render on one plan's board while
counting toward another plan's statistics.

### Nullable

`currentPlanId`, `task.startDate`, `task.dueDate`, `task.recurrence`,
`task.recurrenceEnd`, `task.recurrenceAnchor`, `task.meeting`, `meeting.start`,
`meeting.joinUrl`, `member.email`, and `null` inside `filters.assigneeIds`.
Everything else is non-null after normalization.

---

## Migrations

`migrate(wrapper)` upgrades a stored wrapper to the current version, then runs
normalization. It returns `null` for anything it cannot handle and **never
throws** — the file-import path passes straight in from `JSON.parse`.

| From | To | Change |
|---|---|---|
| 1 | 2 | adds the `priorities` slice (defaults; existing `task.priority` keys already match) |
| 2 | 3 | adds `task.meeting`, defaulting to `null` |
| 3 | 4 | `task.assigneeId` → `task.assigneeIds[]`; filters renamed to match |
| 4 | 5 | strips `recovered` from plans and buckets — see below |
| 5 | 6 | adds `task.recurrenceProcessed`: true for a completed valid recurring task, false otherwise; no inferred series links |

Guarantees:

- **Forward only.** A wrapper whose version exceeds `SCHEMA_VERSION` is rejected
  and its raw recovery bytes are preserved rather than being guessed at.
- **Chained.** A v1 backup passes through every stage to the current version.
- **Malformation-tolerant.** Migration stages run *before* normalization, so they
  never dereference a task value. A `null` task, a primitive, or a `tasks` slice
  that isn't an object is carried through untouched for normalization to drop.
- **Same path everywhere.** legacy migration, canonical reads and workspace imports go
  through `migrate()`, so a restored backup gets identical treatment.

### Why v5 exists, and why it moves no data

The v4 → v5 step does one thing: it **strips `recovered` from every incoming plan
and bucket**. That property had no canonical meaning before v5, so a v4 record
carrying it is an unknown field, not a claim to be a system container — without
this, a hand-edited user plan would be adopted as the recovery container and have
orphan tasks filed into it.

Nothing else moves. Every v4 meeting was written with a start, so none need
repair. What otherwise changed is the **contract**:

- plans and buckets may carry `recovered: true`
- `meeting.start` is now nullable

A v4 reader would mishandle both rather than merely ignore them — it would treat
a generated container as a user plan and duplicate it, and assume a start exists.
The bump makes a v4 reader reject a v5 file instead.

`SCHEMA_VERSION` changes only when the persisted canonical shape changes — never
because validation got stricter.

---

## Normalization and recovery

`normalizeState(state, { now })` is pure and **idempotent**:
`normalizeState(normalizeState(s, o), o)` deep-equals `normalizeState(s, o)`. It
never mutates its input.

`now` is an ISO reference instant used for every generated timestamp. The load
and file-import boundaries each supply one, so a single repair uses one
consistent instant and the result is reproducible.

When `now` is missing or unusable the fixed sentinel `FALLBACK_NOW`
(`1970-01-01T00:00:00.000Z`) is used — **never the current clock**. Reading the
clock there would make identical input produce different output run to run.
Production never sees the sentinel; a 1970 timestamp on a repaired record is a
conspicuous signal that some boundary forgot to pass one.

The governing principle is **repair, don't reject**. Rejecting a damaged backup
drops the user to seed data and costs them everything; repairing costs them
nothing.

### Pass one — identity

Per slice: drop records that aren't plain objects, key everything by its map key,
set `id` to the key, and record an `oldId → key` alias when they disagreed.

Ambiguity is **never resolved by guesswork**. An old id claimed by exactly one
record is aliased; an old id claimed by two or more is ambiguous and gets no
alias at all — picking a winner by sort order or anything else would silently
attach the reference to an arbitrary entity. A stale reference then resolves to
nothing and follows the policy for its own type: member and label references are
dropped, plan and bucket references go through recovery, a priority falls back,
and `currentPlanId` uses its documented fallback rather than guessing. An id
already owned by a real record is never aliased away.

### Pass two — references

Every foreign key above is resolved through those alias maps.

| Situation | Result |
|---|---|
| Reference resolves directly | kept |
| Reference matches a recorded alias | remapped |
| Label / member reference unresolvable | dropped from the list |
| Priority unresolvable | falls back to the lowest-`order` configured priority |
| `currentPlanId` unresolvable | falls back to the earliest plan by `createdAt`, then `id` |
| Filter member reference unresolvable | **dropped, never mapped to `null`** |
| Bucket's `planId` unresolvable | bucket moves to the recovery plan, keeping its tasks |
| Task's `bucketId` unresolvable | task moves to the recovery bucket |

That filter row matters: `null` in `filters.assigneeIds` *is* the Unassigned
filter, so mapping a dangling member id to `null` would quietly turn "assigned to
Alex" into "assigned to nobody" and show a different board.

### Orphan policy

Tasks are never deleted to make the data model tidy. Anything that cannot be
placed goes to a generated recovery container:

- Plan — "Recovered items", preferring the id `__recovered_plan__`
- Bucket — "Recovered tasks", preferring the id `__recovered_bucket__`

Those ids are **preferred, not reserved.** An imported workspace may legitimately
own them, and a user's record is never overwritten or repurposed to make room —
the generated container takes a suffixed id (`__recovered_plan____2`) instead.

Generated containers carry **`recovered: true`**. That marker, not the id, is how
a later repair finds an existing container and reuses it rather than creating a
second one — necessary precisely because the id may have been suffixed.

Containers are created **only when something needs them**, so a healthy workspace
never grows a stray plan. A second normalization finds no orphans (everything was
placed on the first pass) and reuses any existing container, which is what keeps
the operation idempotent.

#### The plan and the bucket are chosen together

They are **one operation, never two independent lookups**. The recovery bucket
always lives inside the selected recovery plan, and an orphan task takes its
`planId` from the bucket it actually lands in. Selecting them separately allowed a
damaged file to produce a task whose plan disagreed with its bucket — which the
next normalization then silently changed.

Selection rules, in order:

1. **Plan:** the lowest-sorted marked plan that is **not archived**. A newly
   recovered task has to be reachable, and a plan the user archived stays
   archived — so if every marked plan is archived, a fresh active one is created.
2. **Bucket:** the lowest-sorted marked bucket **whose `planId` is that plan**. A
   marked bucket pointing at an ordinary or missing plan is not adopted.

#### Consolidation

At most one plan and one bucket keep the marker. Every other marked record is
**demoted to an ordinary record** — it keeps its name, its tasks and its place;
nothing is deleted, renamed or moved. A plan that had been quietly claiming to be
a system container simply stops claiming it.

This covers the malformed cases a hand-edited v5 file can reach: a recovered
bucket pointing at a user plan or a missing plan, several recovered plans or
buckets, an archived recovery plan, and a marker present on only one of the two.

#### Invariants after every normalization

- every `bucket.planId` exists
- every `task.bucketId` exists
- `task.planId === buckets[task.bucketId].planId`
- a generated recovery bucket belongs to the selected recovery plan
- a newly recovered task is reachable through an **active** plan
- at most one marked plan and one marked bucket
- repeated normalization is deeply equal

#### What you can do with a recovered task

Recovery **preserves and exposes** the task: it is visible, editable, completable,
archivable and deletable like any other, and can be moved between buckets *within*
the Recovered items plan. The recovery plan itself can be renamed, archived or
deleted.

**Moving a task to a different plan is not supported yet.** The UI has no
cross-plan move — bulk "Move to bucket" only lists buckets in the current plan.
Rehoming a recovered task therefore means recreating it in the target plan by
hand, or importing a corrected backup. This is a known Phase 0 limitation rather
than an intended workflow.

### Field repair

| Field | Invalid input becomes |
|---|---|
| any string field | its default (`'Untitled task'`, `''`, `'Unknown member'`, …) |
| `startDate` / `dueDate` / filter bounds | `null` — must be `yyyy-MM-dd` **and** a real calendar day (`2026-02-31` is rejected) |
| `createdAt` / `updatedAt` | now, if unparseable by `Date.parse` |
| `completed` / `archived` | coerced with `!!` |
| `order` | the record's index, if not a finite number |
| `assigneeIds` / `labelIds` / `attendeeIds` | filtered to resolvable ids, de-duplicated |
| `checklist` / `notesList` | non-object entries dropped, remaining entries repaired |
| `recurrence` | `null` unless `daily` / `weekly` / `monthly` |
| `recurrenceEnd` | `null` unless a shape the reducer can advance |
| `recurrenceProcessed` | explicit booleans retained in v6; otherwise conservatively true only for completed valid recurring tasks |
| `meeting` | `null` if not an object; otherwise repaired. An unusable `start` becomes **`null`** — the subject and attendees are kept, but a date the user never chose is not invented. The UI treats a startless meeting as a draft: it stays editable, and sending or exporting is disabled until a date is picked |
| `member.email` | `null` unless it is a string containing `@` and no whitespace (a numeric email crashed picker search) |
| `recurrenceAnchor` | `null` unless `{ start, due }` with integer days in 1–31 (either may be `null`) |
| `currentView` | `board` unless one of the five supported views |
| generated checklist / note ids | made unique, so a generated id cannot collide with an explicit one |
| legacy `task.notes` (free text) | migrated into `notesList` as a real note rather than stranded on a dead field |
| `priorities` (whole slice) | the built-in defaults if it would otherwise be empty |

---

## Deletion and cascade

| Action | Cascade |
|---|---|
| `DELETE_PLAN` | deletes its buckets and their tasks; `currentPlanId` moves to another plan if the deleted one was current |
| `DELETE_BUCKET` | deletes the tasks inside it |
| `DELETE_MEMBER` | removes them from every `assigneeIds` and from `filters` |
| `DELETE_LABEL` | removes it from every `labelIds` and from `filters` |
| `DELETE_PRIORITY` | reassigns affected tasks to the first remaining priority; refuses to delete the last one |
| `ARCHIVE_*` | reversible; archived records stay in state and are excluded by `isActive` |

Deletions are undoable (Ctrl+Z) but **only within the session** — history is not
persisted.

Undo/redo preserve current navigation and filters, while dropping member,
label, or priority selections whose entities disappear in the restored content.
Valid selections and the explicit Unassigned (`null`) filter remain intact.

Reducer invariant: a no-op **must** return the same state reference, because the
`undoable` wrapper skips history when `next === present`. All `UPDATE_*` and
`DELETE_*` cases guard on missing ids for this reason.

---

## Per-plan transfer

The separate `planner-plan` JSON export contains one plan and arrays of its
buckets, tasks (including archived tasks), referenced members/labels, and the
optional `priorities` array. Members include meeting-only attendees as well as
task assignees. Priority metadata is limited to priorities used by those tasks.

Import normalizes the isolated incoming records before merging, then allocates
fresh entity IDs and rewires bucket, assignee, label, meeting-attendee and
priority references. Malformed nested fields use the same repairs as workspace
imports, rather than reaching UI controls with unsafe array/string shapes.
Unknown task buckets still use the first imported bucket, or a generated
Imported bucket. Existing destination records are not normalized or replaced.

Older version-1–5 plan files without priority metadata remain accepted: a known
priority key uses its destination configuration; an unknown key resolves to the
destination's first configured priority immediately. Duplicate IDs within an
incoming entity array and non-integer versions are rejected before merging.
The earlier metadata correction was additive. v6 plan exports additionally carry
`recurrenceProcessed`; older plan files migrate with the same conservative rule
as older workspace backups. The canonical v5→v6 migration is explicit.

## Local persistence and ownership

The exclusive Web Lock `planner-workspace-writer-v1` serializes browser UI
ownership. **Its grant is not edit permission or a freshness proof.** Before
publishing permission, the owner must transactionally resolve the predecessor's
saved head/checkpoint and commit a new OPEN writer session in IndexedDB. Its
native grant allows an ordinary dead session to be recovered automatically;
localStorage cache freshness and elapsed time do not determine the chosen data.
Missing/denied Web Locks or IndexedDB fail closed with inert controls.
Only already loaded memory or actually readable raw data can be exported. If
IndexedDB cannot open, its saved/recovery bytes may remain unexportable until
access is restored; no generated example backup substitutes for them. There is
no localStorage write fallback.

Before a canonical snapshot has been validated, the app shows a neutral pending
surface and offers raw recovery only. Generated example data is neither painted
nor exported as the user's workspace during initialization. Losing permission
unmounts every workspace overlay, keeping recovery controls visible.

A 300 ms save commits the draft-aware canonical snapshot with an expected opaque
head revision, session token, generation and local mutation sequence. Session or
revision mismatch rejects the transaction. Request success alone is not a save;
only transaction completion acknowledges it. Acquired/reader-loaded snapshots
are not passively autosaved. Writes are scoped to actual owned mutations.

Input, blur, import, delete and undo actions project synchronously through the
existing history reducer exactly once, then publish that exact state to React.
A delayed React effect never replaces a newer projected snapshot. Focused title
and description stay in a synchronous text overlay; save/export/checkpoint merge
it into canonical task fields. Blur/Enter/close group history instead of recording
every character. Import, undo/redo and deletion invalidate superseded overlays.

Owned mutations schedule asynchronous draft-aware IndexedDB session checkpoints.
The provider coalesces synchronous input bursts and allows one checkpoint in
flight, then captures the latest queued snapshot. Transactions validate the live
session and reject older checkpoint sequences; no per-input localStorage quota
preflight or whole-workspace JSON serialization is required.

Visibility becoming hidden, `pagehide` or unmount captures the newest projection
and focused text. Finalization attempts the optional immutable synchronous
localStorage bridge, then aborts unfinished IDB transactions, closes the database
and releases the native lock. It starts no new IDB checkpoint/save during release;
previously committed data remains intact. Repeated lifecycle events finalize only
once, without waiting for an async callback after freeze. This follows Chrome's
[lifecycle guidance](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
to close database connections and release Web Locks before freezing.

Under the native lock, one successor transaction selects the canonical head at
the predecessor's saved sequence, a valid newer IDB checkpoint when present,
and then only a strictly newer validated final bridge. Equal-sequence content
cannot replace the saved head. It seals the predecessor and opens the successor
fence before editing is enabled. Session/revision checks reject stale writes;
a delayed localStorage cache cannot roll back an acknowledged IDB save.

A visible tab or BFCache restoration reacquires both native ownership and the
durable session contract. Old drafts/nontext edits that conflict with the new canonical head are
exported separately, including when a reader cannot validate current storage.
The drawer closes on permission loss so it cannot obscure recovery controls on
phones. No stale editor is automatically replayed over another owner's content.

### Recovery, migration and reset

A renderer killed without `pagehide` resumes automatically from its newest
validated acknowledged IDB checkpoint or saved head after native grant; a final
journal/manual recovery click is not required. Invalid checkpoint evidence can
be archived while the readable head is used. Unreadable/future canonical data or
invalid ownership records still require the explicit export/recovery/reset path;
no timeout authorizes replacing unreadable content with examples.

Later journal data from an interrupted or unknown session is archived separately,
never replayed over the current head. A consumed/archived localStorage journal is
removed only after durable acknowledgement and only if its raw string still
matches the captured value. The legacy original key is retained.

The "Earlier workspace copies" notice filters content identical to the current
workspace, groups equivalent copies, and offers export or explicit dismissal.
Dismissal of durable copies commits compact tombstones before UI removal and
survives reload; an unexported copy asks for confirmation. Maintenance retains
up to 10 active recovery rows, 20 compact ended session rows plus the current
session, and 100 compact dismissal records per workspace. Oldest excess history
is automatically pruned; archives are not unlimited backups. Emergency copies
that exist only in a suspended tab are labeled memory-only and need export
before destruction.

Close/reload all old-protocol Planner tabs before the storage upgrade. A client
that waited for a native owner and then finds no transactional head refuses
automatic legacy initialization and asks for that upgrade precondition. Existing
IDB authority is never replaced from a later legacy key, even when IDB cannot be
read. A missing IDB head with same-workspace journals also blocks initialization;
partial site-data deletion is not permission to seed over recovery data.

Malformed or future canonical versions and protocol metadata block edits and
remain exportable. Reset requires explicit confirmation and the same exclusive
native lock, including from the error boundary outside the provider. One
transaction archives the old head and available journal/legacy bytes and creates
a fresh normalized head; each bootstrap/reset acquisition uses a new token.
Initial seed data is likewise normalized before persistence, so reload does not
produce a false changed-content recovery copy. Old tokens cannot resurrect the
reset generation. No reset deletes `planner_v1` and then accidentally reloads it
as canonical data.

### Limits

- IndexedDB and the lifecycle journal are local to the browser profile/origin;
  there is no cross-device sync or collaboration service yet.
- localStorage capacity is shared with retained legacy bytes. An optional exit
  bridge quota/denial failure alone does not show a saving alert or force manual
  recovery while IndexedDB works. Failed IDB checkpoint/save transactions do
  surface a warning and focused-text-aware export. Input newer than the last
  acknowledged checkpoint/head can be lost on hide, navigation, close or renderer
  death if no usable final bridge exists. Unfinished database work is aborted at
  release, so only active writes acknowledged beforehand can be relied on then.
- Secure opaque protocol IDs use `crypto.randomUUID` when available or
  `crypto.getRandomValues` otherwise. Plain-HTTP non-localhost access remains
  read-only with exports reachable; this is not authentication or a weakened lock.
- Browser storage can be denied, evicted or explicitly cleared. There is no
  unconditional crash/power-loss guarantee; strict transaction durability is a
  browser hint, not a hardware guarantee. Physical-device testing is separate
  from emulated browser coverage.
- Neither storage nor Web Locks is an authorization or encryption boundary. Any
  same-origin script can access it. Future membership/authentication must be
  enforced by a server.

---

## Mapping to a future API

If this ever grows a backend, the id-keyed slices map to resources roughly:

| Slice | Resource | Notes |
|---|---|---|
| `plans` | `/plans` | |
| `buckets` | `/plans/:id/buckets` | `order` becomes a server-side position |
| `tasks` | `/tasks` | the aggregate root for checklist, notes and meeting |
| `members` | `/workspaces/:id/contacts` | immutable contact IDs; mutable email is contact information, not an authenticated principal or authorization key |
| `labels` | `/labels` | workspace-scoped |
| `priorities` | `/priorities` | workspace-scoped configuration |

Client-only, would **not** map to API resources: `filters`, `currentPlanId`,
`currentView`, `darkMode`, `sidebarCollapsed`, and undo/redo history — all UI
state belonging to a session, not to the workspace.

Workspace requests must use explicit immutable workspace/principal IDs and an
opaque revision/ETag for concurrency. `updatedAt` remains display data. A contact
may link to an authenticated principal only through an explicit authorized
identity link; matching email does not grant membership or task permissions.
Offline entity-ID allocation is an API contract decision; identity remains
stable across transports. The Phase 1 ADR defines tenancy and authentication.
