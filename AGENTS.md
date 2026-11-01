# Planner — project context

Local-first Microsoft-Planner-style task app. **React 18 + Vite + Tailwind, no backend** (state in `localStorage`). This is a mature, fully-built, tested codebase — not a scaffold. Don't re-architect; extend in place and match existing style.

## Run / test / build
- **Dev:** `npm run dev` (port 5173). Node is at `C:\Program Files\nodejs\node.exe` and is **not on PATH** — in a fresh PowerShell, first run:
  `$env:PATH = [System.Environment]::GetEnvironmentVariable("PATH","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("PATH","User")`
  Preview config: `.claude/launch.json`. Stop the dev server before `npm ci` — on Windows it holds `node_modules` open and the install fails with EPERM.
- **Test:** `npm run test:run` (Vitest + jsdom). Unit tests sit beside their module (`src/context/`, `src/utils/`, `src/hooks/`); rendered integration, flow, recovery and axe tests live in `src/test/`.
- **Lint:** `npm run lint` is `eslint . --max-warnings 0` — a single warning fails CI. ESLint 9 flat config (`eslint.config.js`) with jsx-a11y rules as errors; it stays on ESLint 9 because `eslint-plugin-jsx-a11y` doesn't support 10.
- **Build:** `npm run build`.
- **Browser tests:** `npm run test:e2e` (Chromium), `npm run test:e2e:webkit`, `npm run test:e2e:all`. Install browsers with `npx playwright install chromium webkit`. The runner builds and serves production on 4173 with fresh fixed-time fixtures; no developer storage. On this Windows host use `$env:BFCACHE_CHANNEL = 'chrome'` and `$env:ZOOM_CHANNEL = 'chrome'` for full-browser probes. See README for emulation and browser-specific limits. `.vite`, test results and reports are generated/ignored.
- **CI:** `.github/workflows/ci.yml` runs `npm ci` → lint → build → Vitest → Chromium on push/PR to `main` and `phase-0/**`. A tracked pre-push hook (`.githooks/pre-push`, enabled by `git config core.hooksPath .githooks`) runs lint and tests locally; CI remains the real gate.

## Architecture
- **All state** in one React Context + `useReducer` in `src/context/PlannerContext.jsx`, wrapped by an `undoable()` history HOC (history is in-memory only), debounced to `localStorage` key `planner_v1` as `{version, state}`.
- **Schema:** `SCHEMA_VERSION = 5`. `migrate()` chains v1→v2→v3→v4→v5 and is shared by the localStorage load and workspace imports — add a new step for a shape change, never edit an old one. After migrating, `normalizeState()` (`src/context/normalize.js`) repairs identity, then references, in two passes; unresolvable tasks go to a generated "Recovered items" plan. Unreadable raw storage remains intact until explicit reset confirmation; only the owner attempts the optional `planner_v1_backup_unreadable` copy. Raw and in-memory exports remain available when writes fail.
- **Ownership:** `src/utils/workspaceLease.js` holds an exclusive Web Lock named `planner-workspace-writer-v1`. `PlannerProvider` guards dispatch and every workspace write against the live lease; startup loading itself never writes. Pending/read-only controls are inert, with status/export outside. Acquiring/reacquiring loads the latest saved state and clears history before edits; pagehide flushes only as owner, then releases; BFCache pageshow reacquires. Missing/denied coordination fails closed to read-only. Storage events refresh readers, never grant ownership. Keep ancillary settings behind `src/utils/storage.js`. jsdom uses a deterministic lock mock in `src/test/locks.js`; browser tests use real Web Locks.
- **`docs/data-schema.md` is the source of truth** for every entity shape, foreign key, migration and the orphan policy. Update it in the same change as any shape change.
- **Slices** (all id-keyed objects): `plans, buckets, tasks, members, labels, priorities` + `filters, currentView, currentPlanId, darkMode, sidebarCollapsed`. The map key is the canonical identity; a record's internal `id` is a copy.
- The **reducer is pure and exported**; mutate only via `dispatch`. **No-op cases MUST return the same state reference** (`undoable` relies on `next === present` to skip history) — guard `UPDATE_*` on missing ids.
- **Task shape** (summary; full detail in the schema doc): `{ id, planId, bucketId, title, description, priority, startDate, dueDate, assigneeIds[], labelIds[], checklist[], notesList[], recurrence, recurrenceEnd, recurrenceAnchor?, meeting, completed, archived, order, createdAt, updatedAt }`. Dates are local `yyyy-MM-dd` strings — never round-trip them through `toISOString()`, which shifts the day for anyone west of UTC.
- **Views** routed by `currentView` in `src/App.jsx`: board / gantt / schedule / mytasks / archived. Deep-linked via URL hash (`#/plan/:id/:view`, `#/my-tasks`, `#/archived`).
- **DnD:** @dnd-kit (Pointer + Keyboard sensors) for tasks & buckets in `BoardView`; Gantt uses custom pointer-drag rescheduling (gate drag on a ref, not state).
- **Schedule/Gantt:** below 768px Schedule is an agenda; desktop overflow uses the shared Modal and existing TaskDetail. Preserve the task opener before making the Schedule inert, then restore focus after the drawer closes. Gantt has one scroll viewport and sticky task cells (240px desktop / 128px mobile / 44px collapsed). Only primary mouse pointers drag; native button click handles Enter/Space/tap once. Cancellation must never reschedule. Keep the progress tint bounded for custom-colour contrast.
- **Meetings:** `src/utils/meetings/providers.js` is the provider seam. Today's provider opens a pre-filled Outlook compose link (`autoJoinUrl: false`, so the user pastes the join link back). `meeting.start` is local wall time; the UTC offset is applied only when building the outbound URL, and the `.ics` export is the one place that writes UTC.

## Conventions / gotchas
- **Priorities are user-customizable** and live in the `priorities` state slice (default ids `urgent/important/medium/low`). Render badges from hex `priority.color` via `src/components/ui/PriorityBadge.jsx` — never reintroduce Tailwind-class priority styling.
- **Responsive:** desktop must stay visually unchanged; mobile collapses controls into ⋯ overflow menus and an off-canvas sidebar drawer. Contextual surfaces (bulk bar, tooltips) must be **theme-aware** — no hardcoded dark `bg-gray-900` in light mode.
- **Tests run in jsdom** — no Tailwind and no layout:
  - Don't rely on a `hidden` *class* to hide things from Testing Library — conditionally render instead.
  - `offsetParent` is always `null`, and `useFocusTrap` filters on it, so `userEvent.tab()` can't move focus inside a dialog. Test Tab order outside focus traps.
  - axe's `color-contrast` and `region` rules are disabled because jsdom can't paint. Contrast is checked with colour arithmetic or in a real browser, never by axe here.
  - aria-labels can make `/plan name/i` role queries ambiguous; anchor with `/^name/i`.
- **A11y:** modals/drawers use `src/hooks/useFocusTrap.js`; overlays register with `useEscapeClose`, a shared stack so Escape closes only the topmost layer. Listbox pickers keep DOM focus on one element (`CustomSelect`'s listbox, `MemberPicker`'s search input) and move the active option with `aria-activedescendant`; the `DatePicker` grid uses roving tabindex — don't mix the two in one widget. Keep aria-labels on icon-only buttons.

> Deep feature history & past decisions are in the auto-loaded project memory (`project_planner.md`). Prefer reading code over assuming; verify file/line claims before relying on them.
