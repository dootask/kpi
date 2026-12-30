# One-on-One Plugin Project Memory

## Overview

- **Plugin ID**: `one-on-one` (Local AppStore ID: `community_kuaifan_one-on-one`)
- **Name**: 一对一谈话 / One-on-One
- **Categories**: `hr`, `collaboration`
- **Version**: `0.1.0`
- **Author**: `kuaifan`
- **Tech Stack**:
  - Backend: MoonBit 1.0 Native single binary (`src/backend/`) + SQLite WAL (`moonbit-community/sqlite3`) + vendored `src/packages/plugin-kit` & `src/packages/dootask-tools`
  - Frontend: React 19 + Vite + Tailwind CSS v4 + Radix UI + Lucide (`src/frontend/`, base path `/apps/one-on-one/`)
  - Runtime: Distroless container (`dootask/one-on-one:0.1.0`) serving both `/api/*` and pre-compressed (`.br`/`.gz`) static SPA from `/app/public`

## Key Capabilities (0.1.0 Upgraded)

1. **Cross-Session Full-Text Search (`GET /api/search`)**: Triggered by the top-bar **Search** button or single-key `/` outside inputs and overlays (strictly avoids intercepting host modifier shortcuts). Searches accessible pairs' agendas, session summaries, action items, growth records, and author-only private notes with highlighted snippets and direct jump to session.
2. **Annual / Stage Growth Review Report (`GET /api/pairs/:id/review-report`)**: Aggregates sessions, action completion rates, mood/workload distributions, categorized growth logs, and session highlights over preset/custom date ranges with one-click Markdown copy and A4 PDF printing (strictly excludes private notes).
3. **Manager Direct-Report Team Health (`GET /api/team-health`, `POST /api/pairs/:id/care-remind`)**: Strictly aggregates active direct reports (`manager_id == user.userid`) with >21d overdue, consecutive heavy/overloaded, low/declining mood, and rolled-action backlog alerts.
4. **Pre-Meeting Async Check-in (`PUT /api/sessions/:id/checkin/questions`, `POST /api/sessions/:id/checkin`, `POST /api/sessions/:id/checkin/remind`)**: 3-question async intake with idempotent sync into `agenda_items` (via `source_key`) and `sessions.summary`.
5. **Single-Session Markdown Export (`GET /api/sessions/:id/export-markdown`) & Enhanced Action Filters (`GET /api/actions?scope=all|mine|partner|rolled|overdue`)**: One-click clean Markdown copy excluding private notes and quick scope filter pills with overdue badges.
6. **Idempotent SQLite Migrations**: `CREATE TABLE IF NOT EXISTS` (`session_checkins`, `user_upgrade_markers`) + `PRAGMA table_info` check before `ALTER TABLE ADD COLUMN` (`sessions.checkin_summary`, `agenda_items.source_key`), plus idempotent v2 backfill for existing upgraded instances.

## Critical Privacy Invariants (Never Relax)

1. **Strict Two-Party Access Control**: Every pair, session, agenda item, pre-meeting check-in, action item, pulse check-in, private note, growth record, review report, and Markdown export endpoint MUST enforce `user.userid == pair.manager_id || user.userid == pair.member_id`. Third parties—**even system administrators (`user.is_admin == true`)**—MUST receive `403 Forbidden`.
2. **Author-Only Private Notes**: `private_notes` queries, writes, and full-text search MUST strictly filter by `author_id == user.userid`. Never include any private note in counterpart payloads, team health, review reports, or Markdown exports.
3. **Direct-Report Team Health Isolation**: `GET /api/team-health` MUST strictly query only `manager_id == user.userid AND status == 'active'` and never expose other teams or private notes.
4. **Personal Templates Isolation**: Custom agenda templates (`is_builtin = 0`) are strictly owned by `owner_id`; other users (including admins) receive `403 Forbidden` on read/edit/delete.

## Commands

- Backend tests: `cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- Backend native build: `cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon build --target native --release cmd/server`
- Frontend typecheck & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Build Docker image: `docker build -t dootask/one-on-one:0.1.0 -f src/Dockerfile src`

## UI & White-Label Rules

- Strictly follow `../UI_GUIDELINES.md` and `../LOCAL_DEV.md`.
- Keep all user-facing copy OEM white-label neutral (never hardcode host brand names in UI strings, API errors, `config.yml`, `README*.md`, `CHANGELOG*.md`, or `ai-kb/`).
- Right-side drawers must place the close button to the LEFT of the title, use a single `--block` surface without nested cards, freeze exit content via `useFrozenSnapshot(value, open)`, and integrate `holdDrawerCapsule()` + `useBackLayer()`.
