# Delivery (Proof of Delivery) Plugin — Agent Guide

## Overview
- **AppID**: `delivery` (local AppStore ID: `community_kuaifan_delivery`)
- **Stack**: MoonBit 1.0 Native (`src/backend/`, `src/packages/kit/`, `src/packages/dootask-tools/`) + SQLite WAL + React 19 + Vite + Tailwind v4 (`src/frontend/`)
- **Base Path**: `/apps/delivery/` (public customer POD routes at `/apps/delivery/p/:token`)

## Core Domain Invariants (DO NOT BREAK)
1. **Strict Quantity Conservation**: On every delivery line, `dispatched_qty = signed_qty + returned_qty + in_transit_qty(pending_return + redelivery + unattempted) + pending_loss_qty + settled_loss_qty`.
2. **Route Closure Gate**: `Store::close_route` (`POST /api/routes/:id/close`) MUST reject (`409 ROUTE_UNCLEARED`) if any stop is incomplete, any rejected item has not been returned (`rejected_qty > returned_qty`), any shortage/damage has not been adjudicated (`shortage_qty + damaged_qty > settled_loss_qty`), or any pending redelivery has not been scheduled.
3. **Concurrency & Idempotency**: `POST /api/stops/:id/pod` uses `dispatch_version` + `device_event_id`. Duplicate offline retries with the same `device_event_id` + payload hash return idempotently without doubling quantities; stale drivers or stale `dispatch_version` after reassignment receive `409 Conflict` and never overwrite newer PODs.
4. **Single-Stop Isolation**: `build_single_stop_pod_json` (`GET /api/stops/:id/pod`, `GET /api/public/pod/:token`, A4/80mm print views) strictly scopes output to the target stop and never exposes sibling stops on the same route.
5. **Customer Share Revocation**: Revoked, expired, or unknown public share tokens return the identical neutral error `"该链接无效、已过期或已被撤销"`.

## Local Development & Verification
- Backend tests: `export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon test --target native`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/delivery 0.1.0`
- Local deploy (serialized via lock): `flock /tmp/dootask-local-deploy.lock bash -c '/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/delivery 0.1.0 kuaifan && doo app install community_kuaifan_delivery --yes && sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload'`
- Never modify `../_moonbit-kit/` directly; never push or tag without explicit user confirmation.
