# Phase 1 shared-workspace boundary

Status: session lead defaults for readiness planning, 10 November 2026. These
decisions respond to the current request for a shared team workspace; they are
not claims of earlier product approval or implemented backend functionality.
The [Phase 0 entry gates](phase0-readiness.md) must pass before shared-workspace
implementation begins. No authentication, backend, invitations, tenancy or
billing is implemented by this document.

Repository/GitHub review found no Phase 1 issue backlog or checked-in roadmap.
The existing future API sketch in [the schema document](data-schema.md#mapping-to-a-future-api)
and [personal-state follow-up](phase0-followups.md#accepted-one-writer-and-frozen-secondary-tabs)
are useful starting points, not a complete shared-workspace contract.

## Minimal product scope

- One active workspace at a time. Invited people work on the same workspace
  content; a workspace selector must not leak content or drafts between them.
- Three roles: Owner, Editor and Viewer. Owners manage invitations and
  membership. Preserve at least one owner; ownership transfer must be explicit.
- Online, authoritative shared writes. Show pending, saved, failed and conflict
  states distinctly. Offline work may retain a local draft for recovery, but is
  not an acknowledged shared save or an automatic offline write queue.
- Preserve the current Board, Schedule, Gantt, My Tasks, archive, checklist,
  labels, priorities, meetings and import/export behavior within permissions.
- Defer billing, public links, custom roles, nested organizations, presence,
  simultaneous text editing, offline command replay and Microsoft Graph meeting
  automation. Existing Outlook/calendar handoffs remain separate from workspace
  invitations.

## State and identity boundaries

| Boundary | Contents and authority |
| --- | --- |
| Workspace content | Plans, buckets, tasks, labels, priorities and the assignee/contact directory, scoped to a workspace |
| Personal UI | Active workspace/plan/view, search/filters, theme, sidebar and view preferences; never a shared-content mutation |
| Membership | Immutable authenticated principal ID, workspace ID, role and membership status; authoritative service owns these records |
| Drafts | Local editing intent, its base revision and save status; scoped to the account and workspace and retained through a rejected write |
| History | Eligible own operations and their revisions; never a whole-workspace rollback over another person's work |

The current `UI_KEYS` in `PlannerContext.jsx` already distinguish most personal
state. Extract that seam while preserving the existing component/context API,
pure domain transitions and view presentation. Do not rewrite the frontend to
prepare for an API. The local repository introduced for Phase 0 safety remains
local persistence; it does not provide shared server authority.

Contacts are not principals. Today's editable `members` records support
assignees and meeting attendees; creating one, changing its email, or importing
a matching email must not create an account, transfer identity or grant access.
Use immutable authenticated IDs and explicit directory-to-principal links.
Email is a verified contact attribute, not the natural identity key suggested
by the older API sketch. Preserve legacy contacts that have no account link.
Removing a contact and revoking workspace access are separate operations.

## Default permission matrix

These are proposed session defaults to make the first implementation reviewable.
The server must enforce the same capabilities for direct requests, bulk
operations, imports and exports; frontend hiding/disablement is guidance only.

| Capability | Owner | Editor | Viewer |
| --- | --- | --- | --- |
| Read workspace content | Yes | Yes | Yes |
| Create/edit/complete/archive/reorder content | Yes | Yes | No |
| Bulk content changes and content deletion | Yes | Yes | No |
| Manage contact directory, labels and priorities | Yes | Yes | No |
| Import content into this workspace | Yes | Yes | No |
| Export content already authorized to read | Yes | Yes | Yes |
| Invite/revoke members and change roles | Yes | No | No |
| Transfer ownership or delete workspace | Yes, with explicit confirmation | No | No |
| Change own navigation/preferences | Yes | Yes | Yes |

Export permission does not expose authentication data, invitation tokens,
private account settings or content from other workspaces. Imported role-like
fields have no authority. An Editor cannot grant themselves access or elevate
another member through a content import. Bulk commands validate every affected
entity and apply atomically, or return a defined rejection without partial
hidden changes.

Every server operation must authenticate the actor, validate current membership
and role, and verify the target entity belongs to the authorized workspace.
Default denial and checks on every request follow the
[OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
Guessing an ID, changing a route, presenting a cached role, or retaining an old
invitation must not bypass those checks.

## Invitation and membership lifecycle

An Owner issues an invitation scoped to a workspace, recipient and allowed
role. The contract requires an unguessable, expiring, single-use credential,
revocation, and acceptance by the intended verified account. Acceptance is
idempotent and creates at most one active membership. A forwarded invite or
unverified matching email is not sufficient authority. Tokens must not appear
in workspace exports or ordinary logs.

Define pending, accepted, expired and revoked invitation states, and active and
revoked membership states. Reject stale invitations after revocation or role
changes. Enforce the last-owner rule transactionally. Revocation and logout
stop new shared writes and clear unauthorized cached content; retain any
recoverable local intent only within an explicit, account-scoped recovery flow.
Session/authentication technology and invitation delivery are future
implementation decisions; this document does not install or configure them.

## Commands, acknowledgements and conflicts

The future persistence interface should load a workspace with an authoritative
revision and submit bounded domain commands with workspace ID, operation ID and
expected revision. The service derives the actor from authentication, not a
client-supplied user field. A successful acknowledgement returns the committed
revision and canonical result. Duplicate submission of the same operation is
idempotent; retries cannot duplicate tasks, imports or recurring successors.

Use a server-issued revision rather than a client's clock or display
`updatedAt` as the concurrency authority. Conditional requests such as
[`If-Match`](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1) provide
a standard boundary for rejecting lost updates. Stale commands must not silently
replace newer content. Retain the person's proposed values and base revision,
load the current authorized content, and offer an explicit resolution/retry.
Receiving a remote event does not authorize replay of a rejected command.

Completion/successor creation, deletes/cascades, reorders, bulk operations,
imports and invitation acceptance need defined transaction boundaries.
Reconnect or a revision gap requires revalidation before more writes. Lost
acknowledgements, permission revocation, network failure and session expiry must
retain recoverable intent without falsely showing Saved. Realtime delivery or
polling may update views, but neither replaces authoritative write validation.

Shared undo is a conditional inverse of the person's own eligible operation.
It checks the relevant current revision and permission before committing.
If another edit makes that inverse unsafe, preserve current content and explain
why undo cannot apply. Never send the existing local whole-workspace history
snapshot as an unconditional server replacement. Pending local intent may be
cancelled locally before it is acknowledged.

## Explicit migration into a shared workspace

1. Keep an exact local backup and identify its schema/version. Do not erase or
   mutate the local source when a person starts migration.
2. Preview the destination workspace, entity counts, archived/recovered items,
   contact/account mappings, unsupported fields and intended changes. Migration
   does not invite contacts or grant memberships.
3. Confirm a scoped import command with a stable operation ID. Allocate/map
   destination IDs and rewire every reference, including meeting attendees,
   priorities and recurrence state. Do not match accounts by email alone.
4. Commit transactionally and return a receipt containing the import operation,
   destination, committed revision, accepted counts and identity mapping. An
   identical retry returns the same receipt rather than importing twice.
5. Verify the acknowledged result before offering to retire the local copy.
   Retain the original export and a readable migration receipt; failure leaves
   the source available and the destination in its defined pre-import state.

Retain the existing repair/orphan policy at import boundaries, including
visibility of recovered tasks. The Phase 0 schema-6 recurrence marker must
survive supported export/import and duplicate semantics; imported membership or
credential data must never acquire authority. Define a separate API/version
contract when backend implementation is approved instead of silently changing
old canonical migration steps.

## First Phase 1 acceptance slice

After the [entry gates](phase0-readiness.md) are satisfied, the first shared
vertical slice should prove: an Owner invites an Editor and Viewer; each sees
the same authorized plan; the Editor changes a task; a stale second edit is
rejected with its draft intact; the Viewer cannot mutate through the UI or a
direct request; revocation prevents further access; and a migration retry
returns its original receipt. Two-workspace isolation, bulk/import/export
permissions and conditional own-operation undo need explicit negative tests.

This is a design/acceptance boundary. The current readiness work does not claim
that this slice, backend security, shared editing or physical-device acceptance
has been implemented or passed.
