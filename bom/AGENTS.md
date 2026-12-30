# Bill of Materials (`bom`) Plugin Agent Guide

## Overview
- **App ID**: `bom` (`community_kuaifan_bom` in local appstore)
- **Version**: `0.1.0`
- **Image**: `dootask/bom:0.1.0`
- **Base Path**: `/apps/bom/`
- **Stack**: MoonBit 1.0 Native single binary (`src/backend/`) + SQLite WAL + React 19 / Vite 7 / Tailwind v4 SPA (`src/frontend/`) + `gcr.io/distroless/cc-debian12` runtime image.

## Architecture & Invariants
1. **Context Uniqueness**: `bom_headers` unique on `(scope, product_id, factory_id)`; `bom_revisions` monotonic per header (`R1`, `R2`, `R3`, ...).
2. **State Machine**: `draft -> reviewing -> approved -> effective -> superseded`.
   - `draft` / `reviewing` may return to `draft`; `effective` and `superseded` are strictly read-only and cannot be deleted.
   - Effectivity activation runs in a `BEGIN IMMEDIATE` SQLite transaction checking optimistic `version` and non-overlapping `[effective_from, effective_to]` per `(bom_header_id, factory_id)` so concurrent activations allow only one winner (409 for loser).
3. **Exact Rational Arithmetic**: Quantities (`qty_num / qty_den`), UOM conversion factors (`factor_num / factor_den`), fixed scrap, and scrap basis points (`scrap_rate_bps`) are computed using exact `Int64` rational numbers (`rational.mbt`) to eliminate floating-point drift during 100-set multi-level explosions.
4. **Validation Engine**: Checks cycles (recursive path tracking across sub-lines & child BOMs), orphan nodes, non-positive quantities, unconvertible UOMs, alternative group primary count (`=== 1`), mutex feature conflicts, and effectivity overlaps.
5. **Security & Permissions**:
   - Host Bearer authentication via `@plugin_kit.AuthStore` (`users/info`).
   - Stackable roles: `admin`, `engineer`, `quality`, `manufacturing`, `cost`, `viewer`.
   - Cost visibility (`unit_cost_cents`, cost rollups, cost CSV columns) strictly gated to `admin` and `cost` roles.
   - `Idempotency-Key` enforced on write endpoints (same key + same payload hash -> replay original result; different payload hash -> `409 Conflict`).
   - Append-only `bom_events` audit log + transactional `outbox_events` with retry.
   - CSV UTF-8 BOM import preview/dedup (`source_key`) and export formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`).
   - Attachments validated with `@plugin_kit.validate_upload` (magic bytes, extensions, 20 MB limit).
   - **No global `search:` protocol**; only scoped filter parameters on OpenAPI endpoints.

## Commands
- Backend tests: `cd src/backend && moon test --target native`
- Backend build: `cd src/backend && moon build --target native --release cmd/server`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `docker build -t dootask/bom:0.1.0 -f src/Dockerfile src`

## UI Guidelines
- Follow `../UI_GUIDELINES.md` and `../LOCAL_DEV.md`.
- Transparent `body`, host tokens, left-side drawer close button, `holdDrawerCapsule()`, `useAnimatedPresence` dual-effect + `offsetHeight`, `@layer components` for `@media (pointer: coarse)`, no `Cmd/Ctrl+K` hijack (use bare `/`), neutral white-label UI copy.
