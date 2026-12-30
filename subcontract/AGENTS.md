# Subcontract Collaboration (`subcontract`) Plugin Agent Guide

## Overview
- **App ID**: `subcontract` (`community_kuaifan_subcontract` in local appstore)
- **Version**: `0.1.0`
- **Image**: `dootask/subcontract:0.1.0`
- **Base Path**: `/apps/subcontract/`
- **Stack**: MoonBit 1.0 Native single binary (`src/backend/`) + SQLite WAL + React 19 / Vite 7 / Tailwind v4 SPA (`src/frontend/`) + `gcr.io/distroless/cc-debian12` minimal runtime image.

## Architecture & Invariants
1. **Order State Machine**: `draft -> invited -> confirmed -> in_progress -> partially_received -> received -> closed`, plus `on_hold` and `cancelled` (with mandatory reason). Optimistic `version` lock prevents lost updates.
2. **Strict Quantity Conservation**:
   - `ordered_qty = shipped_qty + remaining_qty`
   - `shipped_qty = received_ok + received_ng + short_qty + pending_qty`
   - Original `shipped_qty` is NEVER mutated during receiving exceptions; over-receipts track `over_qty` separately and auto-open an `overage` exception.
3. **Carton Uniqueness & Idempotent Receiving**: `BEGIN IMMEDIATE` transaction locks `(sub_order_id, box_no)` uniqueness. Re-submitting the same box with identical quantities replays the original receipt idempotently; mismatched quantities return `409 Conflict`.
4. **Controlled Drawing Revisions**: After order confirmation, drawings cannot be silently replaced. Change requests set `pending_reconfirm = 1` and block new dispatches/closure until the vendor explicitly re-confirms.
5. **Restricted Vendor Grants & Isolation**: External vendor links store ONLY SHA-256 digests (`token_hash`). Nonexistent, expired, and revoked tokens all return the identical `404` not-found response. External views and vendor-contact roles never expose internal price notes or other vendors' data.
6. **Closed-Order Scorecard Denominator**: Supplier scorecards aggregate strictly over `status = 'closed'` orders so open/in-progress orders never dilute on-time or quality metrics.
7. **Security & Compliance**:
   - Stackable RBAC roles (`admin`, `planner`, `receiver`, `quality`, `vendor_contact`).
   - `Idempotency-Key` middleware (same payload -> replay; different payload -> 409).
   - Append-only `audit_events` + transactional `outbox_events` with retry.
   - Attachment upload validation (extension, magic bytes, 20 MB cap) + drawing watermark headers.
   - UTF-8 BOM CSV export with formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`).
   - **No global `search:` protocol**; only scoped orderNo, lotNo, status, and vendorId filters.

## Commands
- Backend tests: `cd src/backend && moon test --target native`
- Backend build: `cd src/backend && moon build --target native --release cmd/server`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `docker build -t dootask/subcontract:0.1.0 -f src/Dockerfile src`

## UI Guidelines
- Follow `../UI_GUIDELINES.md` and `../LOCAL_DEV.md`.
- Transparent `body`, host semantic tokens, left-side drawer close button, `holdDrawerCapsule()`, dual-effect `useAnimatedPresence` + `offsetHeight`, `@layer components` for `@media (pointer: coarse)`, bare `/` search focus (never Cmd/Ctrl+K), independent `<Suspense>` per lazy drawer, neutral white-label UI copy.
