# Returns & RMA (`returns`) — Plugin Memory

## Architecture
- **Layout**: Flat A-type plugin in `/home/coder/workspaces/dootask-plugins/returns/`.
- **Backend**: MoonBit 1.0 Native (`src/backend/`, module `dootask/returns_server`), using local copies of `src/packages/kit` (`dootask/plugin_kit`) and `src/packages/dootask-tools` (`dootask/tools`), backed by SQLite WAL (`moonbit-community/sqlite3`).
- **Frontend**: React 19 + Vite + Tailwind v4 (`src/frontend/`), `base: '/apps/returns/'`, pre-compressed `.br`/`.gz` built in Docker Stage 1, served by `static_spa` in MoonBit Native binary.
- **Runtime Image**: `dootask/returns:<version>`, multi-stage `gcr.io/distroless/cc-debian12`, `PORT=3000`, `DATA_DIR=/app/data`, `STATIC_DIR=/app/public`.

## Non-Negotiable Invariants (Covered by `moon test`)
1. **Quota Conservation**: `eligible = fulfilled - settled - in_flight` per `order_line_id` inside `BEGIN IMMEDIATE`. Reject/cancel releases quota immediately.
2. **Multi-Parcel Partial Refund Gate**: If `received_parcel_count < expected_parcel_count` or any line has `inspected_qty < requested_qty`, full RMA refund (`scope="full"`) is blocked (`409 PARCEL_INCOMPLETE`); partial refund strictly bounded by `passed_qty` is allowed.
3. **No Double Compensation**: `rma_lines.remedy_locked_mode` (`none` | `refund` | `exchange`). Converting an unshipped OOS exchange to refund locks mode to `refund` and cancels pending replacement shipments; shipping a replacement locks mode to `exchange` and blocks conversion/refund (`409 DOUBLE_REMEDY_FORBIDDEN`).
4. **Unique Refund Receipt**: `refund_refs.receipt_no` is globally unique (case-insensitive check + SQLite `UNIQUE` constraint), returning `409 DUPLICATE_REFUND_RECEIPT` on replay.
5. **Integer-Cent Promo Allocation**: `allocate_discount_cents` (Largest Remainder) and `compute_line_refund_cap_cents` (cumulative boundary difference) guarantee `sum(refunded_cents) <= net_paid_cents` to the exact cent.
6. **Public Portal Security**: `/api/portal/lookup` strictly requires `orderNo + verifyCode`; `/api/portal/invite/:token` exchanges revocable token for short-lived session and clears URL; public JSON projections (`public_safe=true`) omit `internalNotes`, staff IDs, and department trees.

## Common Commands
- Backend tests: `cd src/backend && PATH="$HOME/.moon/bin:$PATH" moon test --target native`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/returns 0.1.0`
- Local upload & install (always under `/tmp/dootask-local-deploy.lock`): see workspace guidelines.

## Constraints
- Never modify `/home/coder/workspaces/dootask-plugins/_moonbit-kit/` or root workspace files.
- Never run `../dootask/cmd` or `git push` without explicit user confirmation.
- Keep all user-facing copy neutral OEM (no hardcoded host brand names).
