# Quality Management System (`qms`) — Project Guide

## Overview
Closed-loop quality nonconformance, containment, 5-Why root cause analysis, CAPA dependency tracking, effectiveness verification, and SLA escalation workspace built with:
- **Backend**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `database/sql` + `modernc.org/sqlite`, `golang.org/x/text`)
- **Frontend**: React 19 + Vite + Tailwind v4 + Radix UI + Lucide + `@tanstack/react-table`, served from `/app/public` with precompressed `.br` / `.gz` assets.
- **Database**: Embedded SQLite in WAL mode (`/app/data/qms.db`), short transactions (`BEGIN IMMEDIATE`), optimistic concurrency (`version` -> HTTP 409), idempotency keys (same key + different payload -> HTTP 409), transactional local outbox, and append-only audit trail (`case_events`).

## Directory Structure
- `config.yml`, `logo.svg`, `README.md`, `README_zh.md`, `.build.yml`, `AGENTS.md`, `CLAUDE.md -> AGENTS.md`
- `0.1.0/`: `config.yml`, `docker-compose.yml`, `nginx.conf`, `CHANGELOG.md`, `CHANGELOG_zh.md`, `openapi.yaml`, `ai-kb/{zh,en}/{concept,howto,faq,menu-map}/`
- `src/Dockerfile`, `src/.dockerignore`
- `src/backend/`: `cmd/server/`, `internal/{config,model,db,auth,exporter,importer,static,httpapi}/`
- `src/frontend/`: React 19 SPA with base path `/apps/qms/`

## Core Quality Invariants
1. **State Machine**: `new -> triaged -> contained -> investigating -> actioning -> verifying -> closed` (plus `rejected` and `reopened`). Closed cases are immutable until reopened with an explicit `reopen_reason`.
2. **Severity Governance**: `S1` (highest) to `S4` (lowest). Escalation is allowed; downgrade requires independent `downgrade_reason` and quality/admin reviewer distinct from reporter. Creating or escalating to `S1`/`S2` auto-generates a containment task.
3. **Containment Quantity Conservation**: Every containment requires a non-empty `scope_object`. `released_qty + scrapped_qty + remaining_qty = quarantined_qty`, `remaining_qty >= 0`. Over-release returns HTTP 422.
4. **CAPA Acyclic Dependencies**: CAPA actions (`corrective | preventive | doc_change | training`) support `depends_on_ids`; DFS cycle detection rejects cycles (HTTP 422). Prerequisite actions must be `completed` before dependent actions complete. All active CAPA actions must complete before verification begins.
5. **Verification Sample Conservation & Threshold**: Frozen `plan_sample_size` denominator and `pass_threshold_bps`. On verify: `pass_qty + fail_qty + invalid_qty == observed_qty`. Pass rate uses frozen `plan_sample_size`. Failing threshold or under-sampling automatically marks verification `failed`, preserves evidence, and reverts case to `actioning`.
6. **Independent Closure**: Case closure requires passed verification, non-empty `close_reason`, and `closer.ID != case.ReporterID` (HTTP 403/422 if self-closing).
7. **Duplicate Detection**: Suggests potential duplicates via `case_links (duplicate_suggestion)` without auto-merging or dropping original records.
8. **Attachment & Export Security**: Attachments validate extension, magic bytes, max size (20 MB), and per-case scope before download. CSV exports include UTF-8 BOM, timezone/caliber header, and formula injection escaping.
9. **No Global `search:` Protocol**: Explicit filter query params only (`status`, `severity`, `owner`, `source`, `date_from`, `date_to`, `factory`, `product`, `lot`).

## Common Commands
- Backend tests: `cd src/backend && go test -v ./...`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Build image: `/home/coder/.claude/plugins/cache/dootask-skills/dootask/0.4.3/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/qms 0.1.0`
- Seed switch: `QMS_SKIP_SEED=true` disables demo seed data on fresh DB.

## UI Standards
- Follow `../UI_GUIDELINES.md`: transparent body, host `tokens.css` semantic tokens, Helvetica Neue font stack, right-side drawers with close button left of title, `useAnimatedPresence` dual-effect + `offsetHeight` reflow, `@layer components` for custom inputs & `@media (pointer: coarse)`, no `Cmd/Ctrl+K` hijacking (use naked `/`), neutral OEM wording.
