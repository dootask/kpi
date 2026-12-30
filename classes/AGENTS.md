# `classes` Plugin Agent Guidelines

- This repository is an independent plugin for academic class scheduling, attendance verification, leave/makeup tracking, and minute-precision hour ledgers.
- Backend: MoonBit 1.0 Native (`src/backend`), SQLite WAL with `PRAGMA foreign_keys = ON`, reusing `src/packages/plugin-kit` and `src/packages/dootask-tools`.
- Frontend: React 19 + Vite + Tailwind v4 (`src/frontend`), following `../UI_GUIDELINES.md`.
- Explicitly do **not** implement or register the workspace global `search:` protocol.
- Maintain strict OEM white-label neutral copy in all user-visible text, documentation, and changelogs.
- Run `moon test` in `src/backend` and `pnpm typecheck && pnpm build` in `src/frontend` after changes.
