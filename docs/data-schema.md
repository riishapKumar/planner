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
  "version": 4,       // SCHEMA_VERSION at the time of writing
  "state": { /* the slices below */ }
}
```

`version` is the **schema** version, not the app version. The `planner_v1` key
name is historical and does not track it.

A second key, `planner_v1_backup_unreadable`, holds the raw string of any blob
that could not be loaded (bad JSON, unknown future version, failed validation).
It is written *before* the seed fallback, so a load failure never silently
destroys the only copy of someone's data.

Two unrelated keys support features rather than data: `planner_reminders`
(on/off) and `planner_reminded_on` (last daily-summary date).

**Current schema version: `4`.**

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

### Plan

```js
{ id, name, description?, color, archived: boolean, createdAt: ISO }
```

### Bucket

```js
{ id, planId, name, color, order: number }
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
  start: 'yyyy-MM-ddTHH:mm',           // LOCAL wall time, no offset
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
member   { id, name, email?, color }
label    { id, name, color }
priority { id, name, color, order: number }
```

`email` is optional; members without one cannot be added as meeting attendees and
the UI says so rather than silently dropping them.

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
`task.recurrenceEnd`, `task.meeting`, `meeting.joinUrl`, and `null` inside
`filters.assigneeIds`. Everything else is non-null after normalization.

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

Guarantees:

- **Forward only.** A wrapper whose version exceeds `SCHEMA_VERSION` is rejected
  and preserved in the backup key rather than being guessed at.
- **Chained.** A v1 backup passes through every stage to the current version.
- **Malformation-tolerant.** Migration stages run *before* normalization, so they
  never dereference a task value. A `null` task, a primitive, or a `tasks` slice
  that isn't an object is carried through untouched for normalization to drop.
- **Same path everywhere.** localStorage loads and workspace file imports both go
  through `migrate()`, so a restored backup gets identical treatment.

`SCHEMA_VERSION` changes only when the persisted canonical shape changes — never
because validation got stricter.

---

## Normalization and recovery

`normalizeState(state)` is pure, deterministic and **idempotent**:
`normalizeState(normalizeState(s))` deep-equals `normalizeState(s)`. It never
mutates its input.

The governing principle is **repair, don't reject**. Rejecting a damaged backup
drops the user to seed data and costs them everything; repairing costs them
nothing.

### Pass one — identity

Per slice: drop records that aren't plain objects, key everything by its map key,
set `id` to the key, and record an `oldId → key` alias when they disagreed.

Ambiguity is resolved **deterministically, not by guesswork**. Keys are sorted, so
when two records claim the same legacy id the first sorted key wins. Later
claimants get no alias at all — a stale reference then resolves to nothing and
falls through to the orphan policy rather than silently attaching to the wrong
entity. An id already owned by a real record is never aliased away.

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
placed goes to a deterministic recovery location:

- Plan `__recovered_plan__` — "Recovered items"
- Bucket `__recovered_bucket__` — "Recovered tasks"

These are created **only when something needs them**, so a healthy workspace never
grows a stray plan. Because the ids are fixed, a second normalization finds them
already present and adds nothing — that is what keeps the operation idempotent.
They are ordinary records: rename, move tasks out, or delete the plan once
you've sorted it out.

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
| `meeting` | `null` if not an object; otherwise repaired — an unusable `start` defaults to 09:00 today rather than discarding the subject and attendees |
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

Reducer invariant: a no-op **must** return the same state reference, because the
`undoable` wrapper skips history when `next === present`. All `UPDATE_*` and
`DELETE_*` cases guard on missing ids for this reason.

---

## localStorage limitations

- **~5 MB per origin**, shared with the backup key. A `QuotaExceededError` is
  surfaced as a persistent red banner rather than being swallowed — beyond that
  point edits stay in memory and are lost on reload.
- **Synchronous and same-origin.** Writes are debounced (300 ms) and flushed on
  `pagehide` and unmount.
- **Per-browser, per-origin.** No sync between devices or profiles; clearing site
  data erases everything. Workspace export/import is the only transport.
- **Strings only.** Everything round-trips through JSON, so `Date` objects and
  `undefined` do not survive — dates are stored as strings by design.
- **Not a security boundary.** Any script on the origin can read it; nothing is
  encrypted.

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
