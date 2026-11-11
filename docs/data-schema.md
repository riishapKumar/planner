# Planner data schema

How the app persists state, what shape it guarantees, and what happens when that
shape is violated.

Source of truth: [`src/context/normalize.js`](../src/context/normalize.js) and
[`src/context/PlannerContext.jsx`](../src/context/PlannerContext.jsx).

---

## Storage wrapper

Everything lives under one `localStorage` key, `planner_v1`:

```jsonc
{
  "version": 5,       // SCHEMA_VERSION at the time of writing
  "state": { /* the slices below */ }
}
```

`version` is the **schema** version, not the app version. The `planner_v1` key
name is historical and does not track it.

A second key, `planner_v1_backup_unreadable`, holds the raw string of any blob
that could not be loaded (bad JSON, unknown future version, failed validation).
Only the writer may attempt that backup write. The original `planner_v1` value
stays untouched until the user explicitly confirms a reset; the recovery banner
offers an exact raw-file export even when the backup-key write fails.

Two unrelated keys support features rather than data: `planner_reminders`
(on/off) and `planner_reminded_on` (last daily-summary date).

**Current schema version: `5`.**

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
  meeting: null | Meeting,
  completed: boolean,
  archived:  boolean,
  order: number,
  createdAt: ISO,
  updatedAt: ISO,
}
```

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

Guarantees:

- **Forward only.** A wrapper whose version exceeds `SCHEMA_VERSION` is rejected
  and preserved in the backup key rather than being guessed at.
- **Chained.** A v1 backup passes through every stage to the current version.
- **Malformation-tolerant.** Migration stages run *before* normalization, so they
  never dereference a task value. A `null` task, a primitive, or a `tasks` slice
  that isn't an object is carried through untouched for normalization to drop.
- **Same path everywhere.** localStorage loads and workspace file imports both go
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
This is an additive transfer-field correction, not a change to canonical
workspace storage: schema remains **5** and no new migration is required.

## localStorage limitations

- **~5 MB per origin**, shared with the backup key. A `QuotaExceededError` is
  surfaced as a persistent accessible banner with an export of the current
  in-memory workspace. Edits remain in memory; export them before closing or
  reloading. Storage denial at startup also leaves the app usable in memory,
  without blindly writing a seed over data that could not be read.
- **Synchronous and same-origin.** Writes are debounced (300 ms) and flushed on
  `pagehide` and unmount only while the tab holds the exclusive workspace lock.
- **Per-browser, per-origin.** No sync between devices or profiles; clearing site
  data erases everything. Workspace export/import is the only transport.
- **Strings only.** Everything round-trips through JSON, so `Date` objects and
  `undefined` do not survive — dates are stored as strings by design.
- **Not a security boundary.** Any script on the origin can read it; nothing is
  encrypted.

### Single-writer ownership

**Known P1 limitation — AUD-COH-01, OPEN:** Chromium can grant the exclusive Web
Lock before the recipient's localStorage cache reflects the preceding writer's
successful save. The grant-time load described below therefore does not prove
current content, and draft PR #19 is blocked from merging. See the
[audit evidence and required handoff contract](phase0-audit.md#aud-coh-01--storage-cache-coherence).
No coherence fix, wrapper metadata or new persistence contract is implemented;
the actual wrapper remains `{ version: 5, state }`.

The current app takes the exclusive Web Lock `planner-workspace-writer-v1` for
this origin. The first granted tab reads its stored snapshot, clears its
undo history, and only then enables editing. Tabs waiting for that lock show a
read-only notice and offer export; workspace controls are inert. Storage events
can refresh their visible snapshot, but do not grant ownership.

All workspace writes use this ownership boundary: initial seed/repair saves,
unreadable-data backup writes, debounced saves, pagehide/unmount flushes, imports,
and confirmed resets. A waiting tab never flushes its old snapshot. The lock is
released after the owner flushes on pagehide, so another tab may take over.
A BFCache-restored page reacquires the lock and reloads before edits resume.
Failed-release snapshots retained by a suspended tab remain available for
explicit export after restoration; they are never merged into a newer saved
workspace automatically.

### Focused task text

Task-detail title and description input events synchronously stage a tab-local
text overlay in the provider. The 300 ms save, export, and lifecycle flush merge
that overlay into canonical task fields, even while the input retains focus.
The lifecycle path captures the snapshot before writing or releasing ownership;
it does not depend on a pagehide React dispatch reaching the committed state.

Blur, Enter, drawer close and navigation commit the text as a grouped undoable
edit. An overlay stays active until its dispatched values are acknowledged by
the committed state. Undo/redo, import and deletion settle/invalidate pending
overlays so old text cannot replay over intentionally replaced content. This
keeps one history entry per completed text edit rather than per typed character.

Releasing ownership retains a candidate for a still-dirty focused editor, even
if its last save succeeded. Reacquisition loads the current workspace and compares
the candidate's touched fields. Read-only storage refreshes and BFCache restoration
also compare against the latest saved state, so a conflicting copy is exportable
while another writer remains open. If that reader load is denied or unreadable,
the retained editor copy is exposed conservatively without replacing the visible
canonical snapshot or writing anything. Different newer text wins; the previous draft
remains available as a separate workspace export. Failed saves and same-tab
conflicts also retain separate recoverable snapshots. No automatic merge occurs.
An ownership/load epoch resets cached editor text; losing edit permission closes
the drawer so its inert surface cannot obscure read-only status/export on phones.

The failed-save warning and snapshot export are also available inside the task
editor. These exports and the error-boundary emergency copy include focused
draft text. Recovery copies are **tab memory only**: they do not survive a real
reload, tab destruction or browser/process termination unless exported first.
Normal working-storage reload/navigation uses the synchronously saved canonical
fields. No draft journal or new persisted field is introduced; schema remains 5.

If Web Locks are unsupported or inaccessible (including an unsuitable browsing
context), the app is read-only with export. It does not substitute a non-atomic
localStorage ownership flag. Use a browser with Web Locks on localhost or HTTPS
for editing. Close or reload any older pre-ownership app tabs: Web Locks only
coordinate clients that participate in the same lock protocol.

This policy adds no persisted fields or coordination keys. The wrapper remains
`{ version: 5, state }`; all v1–v5 migrations and exports remain compatible.
It provides neither collaborative merging nor cross-device sync.

### Recovery and reset

Unreadable JSON or an unsupported future version does not authorize replacement
of its original bytes. The owner can export those bytes, then explicitly confirm
a reset to example data. The general error boundary offers raw stored-data export
and the current in-memory snapshot including staged task text; its reset independently acquires the
same exclusive Web Lock, attempts a raw backup before removal, and refuses to
delete if another writer owns the lock or storage is unavailable.

Reminder preferences and daily notification stamps tolerate unavailable storage.
The app retains an in-memory daily stamp to avoid repeating reminders when the
browser cannot persist the stamp.

---

## Mapping to a future API

If this ever grows a backend, the id-keyed slices map to resources roughly:

| Slice | Resource | Notes |
|---|---|---|
| `plans` | `/plans` | |
| `buckets` | `/plans/:id/buckets` | `order` becomes a server-side position |
| `tasks` | `/tasks` | the aggregate root for checklist, notes and meeting |
| `members` | `/members` | becomes a real user/identity record; `email` the natural key |
| `labels` | `/labels` | workspace-scoped |
| `priorities` | `/priorities` | workspace-scoped configuration |

Client-only, would **not** map to API resources: `filters`, `currentPlanId`,
`currentView`, `darkMode`, `sidebarCollapsed`, and undo/redo history — all UI
state belonging to a session, not to the workspace.

Two things to expect at that point: ids become server-generated (the
key-is-identity rule holds, but the client stops minting them), and
`updatedAt` becomes a concurrency token rather than a display value.
