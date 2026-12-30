# Site Log (`site-log`) — Project Memory

## Overview
- **Plugin ID**: `site-log` (local AppStore ID: `community_kuaifan_site-log`)
- **Version**: `0.1.0` (A-type flat directory layout)
- **Stack**: MoonBit 1.0 Native single-binary backend (`src/backend`, SQLite WAL via `moonbit-community/sqlite3`, shared `plugin-kit` + `dootask-tools`) + React 19 + Vite + Tailwind CSS v4 SPA (`src/frontend`).
- **Base Path**: `/apps/site-log/` (API prefix `/apps/site-log/api`, stripped to `/api` by Nginx trailing slash).

## Hard Constraints
- **No host global `search:` protocol**: Queries strictly use explicit filter parameters (`projectId`, `areaId`, `dateFrom`, `dateTo`, `status`, `severity`, `category`).
- **Data invariants**:
  - One primary daily log per `(project_id, log_date)`. Collaborative edits on `draft`/`returned` merge safely with version increment; stale version returns `409 Conflict` with latest snapshot.
  - Lifecycle: `draft -> submitted -> reviewed -> locked`, or `submitted/reviewed -> returned -> submitted`.
  - Once `locked`, raw fields & child entries reject mutation (`409 LOG_LOCKED`); corrections must go through `POST /api/daily-logs/{id}/amend` with amend date, original date, field, old/new value, reason, and approver.
  - Negative hours/quantities are rejected (`400`).
  - Progress entries require unit, area, and verification source.
  - Severe weather stoppages require authorized role (admin, project manager, or `SITE_LOG_WEATHER_STOP_USER_IDS`).
  - Photos enforce magic-byte/ext/size guard, `(log_id, device_id, device_seq)` idempotency, SHA-256 duplicate digest check, and secondary auth + scope check on download.
  - Offline sync (`/api/offline/sync`) sorts by `device_seq`, deduplicates, and rejects high-risk actions (`submit`, `review`, `lock`, `weather_stop`) with `409 ONLINE_REQUIRED`.
- **UI**: Follow `../UI_GUIDELINES.md` strictly (semantic tokens, transparent `body`, dual-effect `useAnimatedPresence` with `offsetHeight` reflow and unmount guard, `@media (pointer: coarse)` inside `@layer components`, left-aligned drawer close button, `holdDrawerCapsule()`, independent `<Suspense>` per lazy drawer, no `Cmd/Ctrl+K` hijack, host `dialog.confirm` for consequential actions, `toast.*` for feedback).
- **OEM white-label**: Never hardcode host brand names in user-facing copy.

## Build & Test Commands
- Backend tests: `PATH="/home/coder/.moon/bin:$PATH" moon -C src/backend test --target native`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Docker image: `/home/coder/.gemini/config/plugins/dootask/skills/create-plugin/scripts/build_image.sh . 0.1.0`
- Local upload: `/home/coder/.gemini/config/plugins/dootask/skills/create-plugin/scripts/upload_to_appstore.sh . 0.1.0 kuaifan`
- Nginx reload after install: `flock /tmp/dootask-nginx-reload.lock bash -c 'sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload'`
