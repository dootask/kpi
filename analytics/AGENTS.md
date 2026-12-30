# Product Analytics (`analytics`) Plugin Memory

## Overview
- **App ID**: `analytics` (local community ID: `community_kuaifan_analytics`)
- **Version**: `0.1.0`
- **Stack**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `modernc.org/sqlite` WAL, `github.com/dootask/tools/server/go`) + React 19 + Vite (`base: '/apps/analytics/'`) + Tailwind v4 + `@dootask/tools@^3.3.0`.
- **Single container**: `:3000` serves `/api/*`, `/sdk/pa.js`, `/collect/v1/events`, `/api/public/shares/*`, `/p/*`, and precompressed `.br`/`.gz` SPA assets.

## Architecture & Hard Boundaries
1. **Privacy & Consent**:
   - `consent=false` under `consent_required` drops persistence (no visitor ID, no event, no session).
   - `consent=false` under `anonymous_pv` records aggregate `anon_pageviews` only (no persistent visitor ID, no session, no cohort retention).
   - Never persist raw IP, raw query strings, or form values; only referrer host, path templates, whitelisted UTMs & whitelisted props.
   - Bot UAs and internal traffic tokens are filtered before persistence and counted in `ingest_filter_stats`.
   - `site_id + event_id` deduplication guarantees idempotent ingestion; responses confirm persistence only after DB commit.
2. **Analytics Engine (`src/backend/internal/engine/`)**:
   - **Sessionization**: 30-minute idle timeout (`30 * time.Minute`). Late events within 48h trigger recomputation; >48h are isolated (`late_isolated=1`).
   - **Funnels**: Ordered non-consecutive steps within a single session, at most once per step per session, denominator = sessions entering step 1.
   - **Cohorts**: First-visit Day 0..7 retention strictly on consented persistent visitors within elapsed observation windows; explicitly separates `empty`, `unobserved`, `suppressed`, and `value` (including `0`).
   - **Historical Import**: Stored in `daily_rollups` with `source='historical_import'`; strictly excluded from funnel and cohort computations.
   - **k-Anonymity**: `sessions < 10` cells/rows are suppressed (`< 10`) in frozen share snapshots, public share routes, AI read endpoints, and protected CSV exports.
3. **UI Guidelines**:
   - Strictly follow `../UI_GUIDELINES.md` and `../AGENTS.md`.
   - OEM neutral user-facing wording (no host brand names).

## Commands
- Backend tests: `cd src/backend && go test -v ./...`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Build image: `../dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/analytics 0.1.0`
