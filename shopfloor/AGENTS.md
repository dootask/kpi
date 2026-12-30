# Shop Floor Plugin Agent Guide

- **Plugin ID**: `shopfloor` (Flat layout A, version `0.1.0`)
- **Backend**: MoonBit 1.0 Native (`src/backend/`, SQLite WAL via `moonbit-community/sqlite3`, shared `src/packages/plugin-kit` + `src/packages/dootask-tools`)
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI (`src/frontend/`)
- **Image**: `dootask/shopfloor:0.1.0` (3-stage distroless build with precompressed `.br`/`.gz` static assets)

## Core Invariants
1. **Per-Operation Conservation**: `received_qty + rework_in_qty == wip_qty + good_retained_qty + good_transferred_qty + hold_qty + scrap_qty + rework_out_qty`.
2. **Terminal Output & Rolled FPY**: Only terminal operations (`is_terminal = 1`) count toward net good output; rework sub-lots never inflate `first_pass_inspected` or `first_pass_good`.
3. **Idempotency & Downstream Guards**: `device_event_id` deduplicates report/transfer calls; downstream-received quantities block upstream red-ink reversal and work order deletion (`409 DOWNSTREAM_RECEIVED`).
4. **Offline Isolation**: Offline sync validates `op_version_snapshot` and `original_operator_id`, isolates conflicts to `offline_conflicts`, and never auto-hands off to the next operation.
5. **UI Compliance**: Dual-effect `useAnimatedPresence` with `offsetHeight` flush, `@media (pointer: coarse)` inside `@layer components`, transparent `body`, no `Cmd/Ctrl+K` hijack, independent `<Suspense>` per lazy drawer.

## Commands
- Backend tests: `export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon test --target native`
- Frontend check: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/shopfloor 0.1.0`
