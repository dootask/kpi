# Field Service (`fieldservice`) Project Guide

## Overview
- **App ID**: `fieldservice`
- **Local AppStore ID**: `community_kuaifan_fieldservice`
- **Version**: `0.1.0`
- **Tech Stack**: Go 1.25 (`modernc.org/sqlite`, pure-Go static binary) + React 19 + Vite + Tailwind v4 SPA
- **Container Image**: `dootask/fieldservice:0.1.0` (`PORT=3000`, `DATA_DIR=/app/data`, `STATIC_DIR=/app/public`)

## Architecture & Invariants
- Single Go binary serving `/api/*` (and `/apps/fieldservice/api/*`) plus precompressed `.br` / `.gz` SPA assets from `STATIC_DIR`.
- SQLite with `WAL`, `foreign_keys=ON`, short transactions, idempotency keys, append-only `order_events`, local `outbox_events`, and attachment scope re-verification.
- Federated search (`search:` protocol, `GET /api/unified-search`) searches visible work orders, customer sites, service reports, and spare-part materials; `/api/service-orders` retains explicit structured filters (`customer`, `site`, `skill`, `status`, `serviceType`, `techId`, `from`, `to`).
- Core invariants:
  - At most one active `primary` assignment per task; reassignment closes old assignment and emits notifications.
  - `arrival_at >= depart_at`, `leave_at >= arrival_at`; manual time entry requires `manual_reason`; duplicate arrival is idempotent; no GPS requires fallback + `low` trust + reason.
  - Material conservation: `authorized + approved_extra = used + returned + remaining`; excess consumption creates a `pending_approval` draft.
  - Customer sign-off binds to `(report_id, report_version)` + signer snapshot; rejection creates `revisit_required` + linked revisit task.
  - Finalized PDF reports are immutable; revisions increment version and mark previous `superseded`.
  - Offline sync replays events in `(device_seq, occurred_at)` order, deduplicates `(device_id, device_seq)`, and blocks online-only high-risk actions.

## Key Commands
- Backend tests: `cd src/backend && go test ./...`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `/home/coder/.gemini/config/plugins/dootask/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/fieldservice 0.1.0`
- Compliance gate: `python3 /home/coder/.gemini/antigravity-cli/brain/ac616bc7-3ac4-4b5a-a983-c6c5c7b9f7d1/scratch/check_plugin.py fieldservice`

## Workspace References
- Workspace UI guidelines: `../UI_GUIDELINES.md`
- Local dev & hot-reload redlines: `../LOCAL_DEV.md`
- Go 1.25 references: `../esign`, `../trade-docs`
