# Batch Traceability (`trace`) — Project Guide

## Overview
End-to-end lot and serial genealogy workbench covering incoming materials, subcontract conversions, split/merge, multi-input assembly, rework-safe traversal, point-in-time snapshots, source deduplication/conflict queue, and recall impact drills.
- **Backend**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `database/sql` + `modernc.org/sqlite`, `golang.org/x/text`)
- **Frontend**: React 19 + Vite + Tailwind v4 + Radix UI + Lucide, served from `/app/public` with precompressed `.br` / `.gz` assets.
- **Database**: Embedded SQLite in WAL mode (`/app/data/trace.db`), short `BEGIN IMMEDIATE` transactions, optimistic concurrency (`version` -> HTTP 409), idempotency keys (same key + different payload -> HTTP 409), transactional local outbox, and append-only immutable `lot_events`.

## Directory Structure
- `config.yml`, `logo.svg`, `README.md`, `README_zh.md`, `.build.yml`, `AGENTS.md`, `CLAUDE.md -> AGENTS.md`
- `0.1.0/`: `config.yml`, `docker-compose.yml`, `nginx.conf`, `CHANGELOG.md`, `CHANGELOG_zh.md`, `openapi.yaml`, `ai-kb/{zh,en}/{concept,howto,faq,menu-map}/`
- `src/Dockerfile`, `src/.dockerignore`
- `src/backend/`: `cmd/server/`, `internal/{config,model,db,auth,exporter,importer,static,httpapi}/`
- `src/frontend/`: React 19 SPA with base path `/apps/trace/`

## Core Traceability Invariants
1. **Quantity Conservation**: For every lot at configured unit precision (`scale = 10^precision`), `opening + received + produced + returned == consumed + shipped + scrapped + closing`, and `closing >= 0`. Over-consumption, over-split, or over-shipment returns HTTP 422.
2. **Lot & Recall State Machines**:
   - Lot: `open -> partially_consumed -> consumed`, plus `quarantined -> released` and `scrapped`. Quarantined/scrapped lots cannot be consumed, split, or shipped.
   - Recall: `draft -> assessed -> approved -> executing -> closed`. Formal approval & quarantine require quality/admin roles.
3. **Immutable Events & Multi-Input Transformations**: Every inventory/lineage mutation appends immutable `lot_events` and transactional `outbox_events`. Multi-input assembly/merge transformations must enumerate all inputs explicitly.
4. **Rework-Safe Bounded Traversal**: Non-rework cycles are rejected on write (HTTP 422). Explicit `is_rework = true` edges are permitted, marked in traversal output (`cycle_detected: true`), and traversed safely using visited sets and `max_depth` bounds (default 10, max 20) with per-level pagination.
5. **Source Deduplication & Conflict Queue**: Deduplicate by `(source_system, external_id, source_version)`. Identical payload returns the original entity without double-accounting; conflicting payload queues into `source_records (status = 'conflict')` and marks lot `data_quality = 'conflict'` without silently overwriting.
6. **Point-in-Time Reproducible Snapshots**: `POST /api/trace/snapshots` evaluates lineage strictly for records with `occurred_at <= as_of`, freezing the full JSON graph and SHA-256 digest.
7. **No Global `search:` Protocol**: Only explicit query parameters (`lot_no`, `serial_no`, `source_system`, `status`, `data_quality`, `date_from`, `date_to`, `as_of`, etc.) are supported.
8. **Attachment & CSV Security**: Attachments enforce extension whitelist, magic bytes, 20 MB max size, ZIP decompression budget, and scope-checked downloads. CSV exports include UTF-8 BOM, timezone/caliber header, optional customer masking, and formula-injection escaping.

## Common Commands
- Backend tests: `cd src/backend && go test -v ./...`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Build image: `/home/coder/.claude/plugins/cache/dootask-skills/dootask/0.4.3/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/trace 0.1.0`
- Seed switch: `TRACE_SKIP_SEED=true` disables demo seed data on a fresh DB.

## UI Standards
- Follow `../UI_GUIDELINES.md`: transparent body, host `tokens.css` semantic tokens, Helvetica Neue font stack, right-side drawers with close button left of title, `useAnimatedPresence` dual-effect + `offsetHeight` reflow, `@layer components` for custom inputs & `@media (pointer: coarse)`, no `Cmd/Ctrl+K` hijacking (use naked `/`), neutral OEM wording.
