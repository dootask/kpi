# Trade Documents (`trade-docs`) — Project Guide

## Overview
Export trade documentation workbench built with:
- **Backend**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `database/sql` + `modernc.org/sqlite`, `excelize/v2`, `archive/zip`, `math/big` exact decimal/volume arithmetic).
- **Frontend**: React 19 + Vite + Tailwind v4 + Radix UI + Lucide + `qrcode`, served from `/app/public` with precompressed `.br` / `.gz` assets.
- **Database**: Embedded SQLite in WAL mode (`/app/data/trade-docs.db`), short write transactions (`BEGIN IMMEDIATE`), optimistic concurrency (`version`), immutable JSON snapshots in `doc_versions`.

## Directory Structure
- `config.yml`, `logo.svg`, `README.md`, `README_zh.md`, `.build.yml`, `.gitignore`
- `0.1.0/`: `config.yml`, `docker-compose.yml`, `nginx.conf`, `CHANGELOG.md`, `CHANGELOG_zh.md`, `openapi.yaml`, `ai-kb/{zh,en}/{concept,howto,faq,menu-map}/`
- `src/Dockerfile`, `src/.dockerignore`
- `src/backend/`: `cmd/server/`, `internal/{config,model,db,auth,docengine,importer,exporter,static,httpapi}/`
- `src/frontend/`: React 19 SPA with base path `/apps/trade-docs/`, including public share/embed route `/apps/trade-docs/s/:token`

## Core Domain Invariants
1. **Mixed-Carton Volume**: Volume is calculated strictly at the package header level (`(L/100)*(W/100)*(H/100)*package_count` in exact `math/big.Rat`), never multiplied by SKU line count inside a mixed carton.
2. **Split-Shipment Allocation Cap**: Total `allocated_qty` across all non-voided shipments for any `order_line_id` must be `<= ordered_qty` (enforced inside SQLite `BEGIN IMMEDIATE` transaction -> HTTP 422/409).
3. **Net <= Gross Weight**: Every package and shipment total must satisfy `net_weight_kg <= gross_weight_kg`; violations block validation and issuance (HTTP 422).
4. **Unique Carton Ranges**: Carton number ranges `[carton_no_from, carton_no_to]` cannot overlap within the same shipment.
5. **Immutable Issued Snapshots**: Issuing freezes all party headers, lines, packages, totals, amount-in-words, and template config into `doc_versions.snapshot_json` (+ SHA-256 hash). Later master data edits never affect issued revisions, printouts, XLSX, or ZIP exports.
6. **Copy Shipment Hygiene**: Copying a shipment always generates fresh shipment/invoice/PL/SI numbers, resets dates to today, resets status to `draft`, and clears signature/stamp labels.
7. **Share Security & Neutrality**: High-entropy share tokens are stored only as SHA-256 digests; revoked/expired/unknown tokens return identical neutral errors; public views/exports strip `internal_cost` and `internal_notes`.

## Common Commands
- Backend tests: `cd src/backend && go test -v ./...`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Build image: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/trade-docs 0.1.0`
- Seed switch: `TRADE_DOCS_SKIP_SEED=true` disables demo seed data on fresh DB.

## UI Standards
- Follow `../UI_GUIDELINES.md`: 5 main tabs (`出运批次｜制单台｜资料模板｜发放记录｜统计`), workbench desktop split (data left / A4 preview right) and mobile toggle, right drawers with left-aligned close button and flat single-surface body, transparent body, semantic tokens from host `tokens.css`, Helvetica Neue font stack, neutral OEM wording.
