# Staff Shift (`shift`) Agent Guide

## Architecture
- **Backend**: MoonBit 1.0 Native (`src/backend/`, package `dootask/shift_server`), single static-linked binary serving `/api/*`, `/downloads/*`, and pre-compressed `.br`/`.gz` SPA assets.
- **Database**: SQLite WAL (`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 8000;`), tables: `stores`, `employees`, `qualifications`, `availability`, `shift_templates`, `coverage_rules`, `rosters`, `shift_assignments`, `swap_requests`, `attendance`, `roster_events`, `idempotency_keys`, `outbox_notifications`, `uploads`, `role_bindings`, `saved_views`, `app_kv`.
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 (`src/frontend/`), strict host UI token compliance, dual-effect `useAnimatedPresence`, `@layer components` coarse media queries, independent `<Suspense>` per lazy drawer.
- **Explicit Exclusion**: Global `search:` protocol is intentionally NOT implemented. Filtering uses structured store, employee, position, date, and status query parameters only.

## Key Commands
- Backend tests: `cd src/backend && moon test --target native`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Docker build: `docker build -f src/Dockerfile -t dootask/shift:0.1.0 src`
