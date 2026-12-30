# Item Rental (`rental`) Plugin Memory

- **AppID**: `rental` (version `0.1.0`, flat A-layout)
- **Backend**: MoonBit 1.0 Native (`src/backend`, SQLite WAL via `moonbit-community/sqlite3`, inlined `src/packages/plugin-kit` & `src/packages/dootask-tools`)
- **Frontend**: React 19 + Vite 7 + Tailwind v4 (`src/frontend`, `base: '/apps/rental/'`, `date-fns`, `signature_pad`, `qrcode`, `radix-ui`, `@dootask/tools`)
- **Container Image**: `dootask/rental:0.1.0` (multi-stage distroless, precompressed `.br` + `.gz` static assets)

## Core Invariants
1. Half-open `[start, end)` intervals with `buffer_before_min` / `buffer_after_min` (e.g., A ends 12:00 + 30m buffer => B earliest 12:30).
2. Bundle pools lock all component parts atomically inside one `BEGIN IMMEDIATE` transaction; shared unique units cannot overlap across kits.
3. Quantity pools compute peak concurrent usage via boundary sweep-line (`-qty` before `+qty` at equal timestamps).
4. Returning the main physical unit never releases unreturned mandatory accessories; unit stays `pending_inspect` and rejects inspect-pass until resolved.
5. Overdue physical units (`status != 'available'`) strictly block checkout of subsequent bookings (`UNIT_OVERDUE_BLOCKED`) and suggest replacements without auto-bumping.
6. Deposit ledger enforces `balance = collected - refunded - approved_deduction >= 0`, forbids self-approval of financial deductions, and excludes deposits from rental revenue.
7. Guest public projection exposes only external category availability counts and pricing, never internal schedules, names, or booking IDs.

## Commands
- Backend tests: `export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon test --target native`
- Frontend check/build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/rental 0.1.0`
