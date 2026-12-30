# Bank Reconciliation (`reconcile`) — Project Guide

## Overview
Multi-entity, multi-account bank & payment reconciliation workspace built with:
- **Backend**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `database/sql` + `modernc.org/sqlite`, `excelize/v2`, `golang.org/x/text`, `math/big` exact ratios + integer minor units)
- **Frontend**: React 19 + Vite + Tailwind v4 + Radix UI + Lucide + `@tanstack/react-table`, served from `/app/public` with precompressed `.br` / `.gz` assets.
- **Database**: Embedded SQLite in WAL mode (`/app/data/reconcile.db`), short write transactions (`BEGIN IMMEDIATE`), optimistic concurrency (`version` + conditional remaining checks -> HTTP 409).

## Directory Structure
- `config.yml`, `logo.svg`, `README.md`, `README_zh.md`, `.build.yml`
- `0.1.0/`: `config.yml`, `docker-compose.yml`, `nginx.conf`, `CHANGELOG.md`, `CHANGELOG_zh.md`, `openapi.yaml`, `ai-kb/{zh,en}/{concept,howto,faq,menu-map}/`
- `src/Dockerfile`, `src/.dockerignore`
- `src/backend/`: `cmd/server/`, `internal/{config,model,db,auth,importer,matcher,exporter,static,httpapi}/`
- `src/frontend/`: React 19 SPA with base path `/apps/reconcile/`

## Core Accounting Invariants
1. **Integer Minor Units**: All monetary amounts stored as `int64` minor units (e.g., cents/fen). Never use float for money arithmetic.
2. **Bank Line Balance**: `amount_cents = allocated_cents + adjusted_cents + remaining_cents`, with `remaining_cents >= 0`. Example: `99700 = (60000 + 40000) + (-300) + 0`.
3. **Open Item Guard**: `0 <= allocated_cents <= amount_cents` enforced transactionally with conditional SQL `UPDATE` returning `409 Conflict` on race.
4. **Reversal Entries**: Undoing an allocation or adjustment never mutates history; it inserts a counter-entry (`signed_amount_cents = -original`) and marks the source `is_reversed = 1`.
5. **Matching Guard**: Same currency & direction required; combo search bounded to 20 candidates / max 4 items / 150ms budget; tied top scores or non-zero variances are NEVER auto-confirmed.
6. **Period Close Guard**: Opening balance diff `!= 0` (even 1 cent), statement continuity diff `!= 0`, or reconciliation variance `!= 0` strictly blocks close (HTTP 422).
7. **Duplicate Protection**: Same `file_hash` per account+source rejected; same non-empty `bank_tx_no` per account deduplicated; missing `bank_tx_no` with identical date/amount/counterparty flagged `suspected_duplicate = 1` without merging.

## Common Commands
- Backend tests: `cd src/backend && go test -v ./...`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Build image: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/reconcile 0.1.0`
- Seed switch: `RECONCILE_SKIP_SEED=true` disables demo seed data on fresh DB.

## UI Standards
- Follow `../UI_GUIDELINES.md`: 5 main tabs (`流水｜匹配台｜认领与差异｜关账报表｜账户规则`), right-side drawers with close button on the left of title, transparent body, semantic tokens from host `tokens.css`, Helvetica Neue font stack, neutral OEM wording (no hardcoded host brand words).
