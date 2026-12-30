# Leave Balance (`leave`) Plugin Project Guide

## Overview
- **App ID**: `leave` (local install ID: `community_kuaifan_leave`)
- **Version**: `0.1.0`
- **Stack**: MoonBit 1.0 Native single-binary backend + SQLite WAL (`src/backend/`, `src/packages/moonbit_kit/`, `src/packages/dootask-tools/`) + React 19 / Vite / Tailwind v4 SPA frontend (`src/frontend/`).
- **Packaging**: Flat A-type plugin layout with multi-stage `src/Dockerfile` (`.br`/`.gz` precompression + `gcr.io/distroless/cc-debian12`).

## Key Architecture Rules
1. **Minute-based ledger & FEFO buckets**: All balances, durations, holds, allocations, and ledger entries are stored in `Int32` minutes. Allocation always follows earliest `expiry_date` first (non-empty before empty), then `effective_date`, then `created_at`.
2. **Expired bucket immutability**: Releasing a hold or refunding a deduction against an already-expired grant bucket (`expiry_date != "" && today > expiry_date`) MUST NOT extend its expiry or restore available balance — returned minutes immediately become `expired_minutes` with a `refund_expired` ledger entry.
3. **Closed period immutability**: Once a `close_runs` entry is `committed` for a `period_key`, changing or activating a new policy version never recalculates that closed period.
4. **Dual-review adjustment**: `reviewer_userid == initiator_userid` is strictly forbidden (HTTP 403 `SELF_REVIEW_FORBIDDEN`).
5. **External event idempotency**: `(source_system, external_id, external_version, event_type)` is unique; repeated `approve` events return the original applied hold without double-deducting.
6. **Privacy**: Team calendar endpoints MUST NOT return private `reason` strings.
7. **OEM Neutrality & UI**: Follow `/home/coder/workspaces/dootask-plugins/UI_GUIDELINES.md` and avoid hardcoded host brand names in end-user copy.

## Commands
- Backend tests: `export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon test`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `docker build -t dootask/leave:0.1.0 -f src/Dockerfile src`
