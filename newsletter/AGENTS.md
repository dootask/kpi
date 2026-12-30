# Newsletter Plugin Project Memory

## Overview
- **App ID**: `newsletter` (local AppStore ID `community_kuaifan_newsletter`)
- **Stack**: Go 1.25 (`CGO_ENABLED=0`, `modernc.org/sqlite` WAL + `PRAGMA foreign_keys=ON`) + React 19 + Vite 7 + Tailwind v4 SPA.
- **Layout**: Flat A-type (`config.yml`, `.build.yml`, `0.1.0/`, `src/{backend,frontend,Dockerfile}`).
- **Global Search**: Intentionally does **NOT** implement or register the host `search:` protocol.

## Architecture & Invariants
1. **Email Normalization**: Domain lowercased only; local-part preserved verbatim (no dot stripping, no `+` tag removal).
2. **Consent & Suppression**:
   - Double opt-in `GET /public/confirm` is preview-only; `POST /public/confirm` activates.
   - Workspace suppression (`unsubscribed`, `hard_bounce`, `complaint`) overrides all list memberships.
   - CSV imports never elevate `consent_generation` or revive `unsubscribed`/`suppressed` subscribers; rows without proof go to `quarantined`.
   - Re-subscribing increments `consent_generation` via double opt-in, but never clears `hard_bounce` or `complaint` suppressions.
3. **Campaign & Delivery State Machine**:
   - Campaign: `draft -> in_review -> approved -> scheduled -> sending <-> paused -> completed` (or `cancelled`). Author cannot self-approve.
   - Delivery: `queued -> leased -> submitted_to_relay` (SMTP 250 only, NOT `delivered`), `failed`, `uncertain` (post-DATA timeout; never auto-resent on restart; manual retry requires explicit duplicate-risk acknowledgement), `suppressed`, `cancelled`, `delivered` (only on trusted verified delivery event).
   - Runtime re-check right before SMTP submission blocks subscribers who unsubscribed or were suppressed after scheduling snapshot.
   - EML export works without external SMTP and never increments `submitted_to_relay`.
4. **SMTP Credentials & Callbacks**:
   - SMTP secrets stored in `smtp_credentials` and never returned in API responses or audit logs.
   - `POST /api/callbacks/delivery-events` verifies HMAC-SHA256 signature and deduplicates via `source_event_key`.
   - Tracking pixels/links disabled by default; machine prefetch events flagged separately.
5. **UI & Host Alignment**:
   - Follow `../UI_GUIDELINES.md` and `../LOCAL_DEV.md`.
   - Dual-effect `useAnimatedPresence` (`src/frontend/src/lib/use-animated-presence.ts`) with `offsetHeight` flush + `!rendered` guard.
   - All custom inputs and `@media (pointer: coarse)` rules inside `@layer components`.
   - Transparent `body` (no `html.light/dark body` background in `index.html`).
   - Independent `<Suspense>` per lazy Drawer; close button strictly left of title; `holdDrawerCapsule()` dynamic alignment.
   - Never hijack `Cmd/Ctrl+K`; never hardcode host brand names in user-facing copy.

## Local Build & Test Commands
- Backend tests: `cd src/backend && go test -v ./...`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `../dootask-skills/skills/create-plugin/scripts/build_image.sh . 0.1.0`
- Compliance gate: `python3 /home/coder/.gemini/antigravity-cli/brain/ac616bc7-3ac4-4b5a-a983-c6c5c7b9f7d1/scratch/check_plugin.py newsletter`
