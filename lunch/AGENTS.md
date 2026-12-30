# Team Lunch (`lunch`) Plugin Developer Guide

- **Plugin ID**: `lunch` (local AppStore install ID: `community_kuaifan_lunch`)
- **Version**: `0.1.0`
- **Backend**: MoonBit 1.0 Native (`src/backend/`) + SQLite WAL (`DATA_DIR/lunch.db`) + vendored `src/packages/moonbit_kit` & `src/packages/dootask-tools`
- **Frontend**: React 19 + Vite + Tailwind v4 (`src/frontend/`, `base: '/apps/lunch/'`)
- **Container**: Multi-stage `src/Dockerfile` (`node:22-slim` with `.br`/`.gz` pre-compression -> MoonBit Native release binary -> `gcr.io/distroless/cc-debian12`)

## Key Commands

```bash
# Backend unit & blocking concurrency tests
export PATH="$HOME/.moon/bin:$PATH"
cd src/backend && moon test --target native -v

# Frontend typecheck & build
cd src/frontend && pnpm typecheck && pnpm build

# Build Docker image
docker build -t dootask/lunch:0.1.0 -f src/Dockerfile src
```

## Core Invariants

1. **Integer Cents Ledger**: All meal prices, subsidy allowances, and refunds are integer cents (`Int32`). Subsidy never exceeds order price; cancel/halt refunds exact original split with atomic status guard to prevent double refunds.
2. **Atomic Stock & Pickup**: Both stock reservation (`reserved_qty + qty <= stock_limit`) and portion pickup verification (`WHERE status IN ('ordered','locked','ready')`) run inside `BEGIN IMMEDIATE` transactions with `SELECT changes()` verification.
3. **Hard Server Cutoff**: Order create/modify/cancel checks `now_ms >= slot.cutoff_at` directly on the server without depending on background timer execution.
4. **Scoped RBAC & Zero-PII Vendor Projection**: Public vendor links (`/api/public/vendor-batch/:token`, UI `/apps/lunch/vendor/:token`) hash tokens with SHA-256, return only aggregated quantities, and send `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
5. **UI & OEM Rules**: Follow `../UI_GUIDELINES.md` and keep all user-facing copy OEM white-label neutral.
