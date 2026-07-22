# Planner — project context

Local-first Microsoft-Planner-style task app. **React + Vite + Tailwind, no backend** (state in `localStorage`). This is a mature, fully-built, tested codebase — not a scaffold. Don't re-architect; extend in place and match existing style.

## Run / test / build
- **Dev:** `npm run dev` (port 5173). Node is at `C:\Program Files\nodejs\node.exe` and is **not on PATH** — in a fresh PowerShell, first run:
  `$env:PATH = [System.Environment]::GetEnvironmentVariable("PATH","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("PATH","User")`
  Preview config: `.claude/launch.json`.
- **Test:** `npm run test:run` (Vitest + jsdom). ~156 tests: pure unit (reducer/helpers) + RTL integration (`src/test/`).
- **Build:** `npm run build`. CI: `.github/workflows/ci.yml` (build + tests on push/PR to main).

## Architecture
- **All state** in one React Context + `useReducer` in `src/context/PlannerContext.jsx`, wrapped by an `undoable()` history HOC, debounced to `localStorage` key `planner_v1` as `{version, state}` (`SCHEMA_VERSION = 2`; `migrate()` upgrades v1→v2 — don't break it).
- **Slices** (all id-keyed objects): `plans, buckets, tasks, members, labels, priorities` + `filters, currentView, currentPlanId, darkMode, sidebarCollapsed`.
- The **reducer is pure and exported**; mutate only via `dispatch`. **No-op cases MUST return the same state reference** (`undoable` relies on `next === present` to skip history) — guard `UPDATE_*` on missing ids.
- **Task shape:** `{ id, planId, bucketId, title, description, priority, startDate, dueDate, assigneeId, labelIds[], checklist[] (items {id,text,completed}), notesList, recurrence, recurrenceEnd, completed, archived, order, createdAt, updatedAt }`.
- **Views** routed by `currentView` in `src/App.jsx`: board / gantt / schedule / mytasks / archived. Deep-linked via URL hash (`#/plan/:id/:view`, `#/my-tasks`, `#/archived`).
- **DnD:** @dnd-kit (Pointer + Keyboard sensors) for tasks & buckets in `BoardView`; Gantt uses custom pointer-drag rescheduling (gate drag on a ref, not state).

## Conventions / gotchas
- **Priorities are user-customizable** and live in the `priorities` state slice (default ids `urgent/important/medium/low`). Render badges from hex `priority.color` via `src/components/ui/PriorityBadge.jsx` — never reintroduce Tailwind-class priority styling.
- **Responsive:** desktop must stay visually unchanged; mobile collapses controls into ⋯ overflow menus and an off-canvas sidebar drawer. Contextual surfaces (bulk bar, tooltips) must be **theme-aware** — no hardcoded dark `bg-gray-900` in light mode.
- **Tests run in jsdom** (no Tailwind applied): don't rely on a `hidden` *class* to hide things from Testing Library — conditionally render instead. aria-labels can make `/plan name/i` role queries ambiguous; anchor with `/^name/i`.
- A11y: modals/drawers use `src/hooks/useFocusTrap.js`; keep aria-labels on icon-only buttons.

> Deep feature history & past decisions are in the auto-loaded project memory (`project_planner.md`). Prefer reading code over assuming; verify file/line claims before relying on them.
