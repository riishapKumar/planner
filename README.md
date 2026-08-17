# Planner

A Microsoft Planner–style project management app. React + Vite + Tailwind, with
drag-and-drop boards, Gantt and calendar views, recurring tasks, archive,
undo/redo, and per-plan / whole-workspace export-import. State is local-first
(persisted to `localStorage`); there is no backend.

The persisted shape, migration guarantees, and how damaged backups are repaired
are documented in [docs/data-schema.md](docs/data-schema.md).

## Development

```bash
npm install
npm run dev      # start the dev server (http://localhost:5173)
npm run build    # production build
npm run preview  # preview the production build
```

## Testing

The suite mixes pure unit tests (reducer, history, due-date grouping, plan
transfer) with React Testing Library integration tests that drive the real app
through critical flows (create/edit/archive/recurring/filter/undo).

```bash
npm run test       # watch mode (Vitest)
npm run test:run   # single run (used by CI)
```

Tests run in a `jsdom` environment configured in `vite.config.js`, with global
setup in `src/test/setup.js`.

## CI

`.github/workflows/ci.yml` runs on every push and pull request to `main`: it
installs dependencies, runs the production build, and runs the full test suite
(`npm run test:run`). The job fails if the build or any test fails.
