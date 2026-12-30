# Mailroom (`mailroom`) Plugin Engineering Notes

## Overview
- **App ID**: `mailroom` (local AppStore ID: `community_kuaifan_mailroom`, version `0.1.0`)
- **Backend**: MoonBit 1.0 Native (`src/backend/`, package `dootask/mailroom_server`), reusing vendored `src/packages/moonbit_kit` and `src/packages/dootask-tools`, SQLite WAL persistence in `${DATA_DIR}/mailroom.db` and private attachments in `${DATA_DIR}/uploads/`.
- **Frontend**: React 19 + Vite + Tailwind v4 (`src/frontend/`), base path `/apps/mailroom/`, strict adherence to workspace `../UI_GUIDELINES.md`.

## Key Commands
- Backend tests: `export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon test --target native`
- Backend release build: `export PATH="$HOME/.moon/bin:$PATH" && cd src/backend && moon build --target native --release cmd/server`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `docker build -t dootask/mailroom:0.1.0 -f src/Dockerfile src`

## Core Invariants (Never Regress)
1. **Multi-unit partial pickup**: Picking 2 of 3 units sets parcel status to `partial_picked` with 1 remaining `stored` unit; picking the final unit transitions to `picked` and immediately invalidates pickup codes and active grants.
2. **Immediate code/grant invalidation**: Reassigning recipient, revoking a proxy grant, voiding an intake batch, or completing pickup immediately invalidates old pickup/proxy codes (HTTP 410/403).
3. **Valuable & cooldown protection**: Valuable parcels reject proxy grants (`403 VALUABLE_NO_PROXY`); exceeding `max_code_failures` per site triggers cooldown (`429 CODE_COOLDOWN`).
4. **Inventory mid-count auto-reconciliation**: Parcels legitimately picked/returned during an active count are marked `auto_reconciled` based on latest custody events instead of `missing`.
5. **Cross-site zero-leak isolation**: Clerks bound to Site A scanning or querying Site B waybills/parcels/codes receive sanitized `403`/`404` without exposing any Site B recipient, shelf, or parcel metadata.
