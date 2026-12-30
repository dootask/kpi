# Customer Loyalty (`loyalty`) Agent Notes

- **Stack**: MoonBit 1.0 Native single-binary backend (`src/backend`, SQLite WAL + `plugin-kit` + `dootask-tools`) + React 19 / Vite 7 / Tailwind CSS v4 SPA (`src/frontend`).
- **Scope**: Loyalty points ledger, tiers, coupons, benefits, redemptions, manual adjustment approvals, fraud flags/freeze, consents, and idempotent expiry. Does NOT implement CRM master data, POS checkout/payment, marketing broadcast, GL accounting, or global host `search:` protocol.
- **Invariants**:
  1. Balance conservation: `opening + earned + reversed_in - spent - expired - reversed_out = closing`, always derived from `point_ledger` inside a transaction.
  2. External source uniqueness: `(source_system, source_id, version)` unique; same `Idempotency-Key` + same payload replays cached response, different payload returns `409 Conflict`.
  3. Atomic redemption: points deduction + coupon stock decrement + voucher issuance execute in one SQLite `BEGIN IMMEDIATE` transaction.
  4. Manual adjustments require explicit approval before touching `point_ledger` / `balances`.
  5. Nightly expiry tracks per-lot `expired_amount` and unique expiry source keys so restarts never double-deduct.
  6. Fraud flagging freezes suspicious accounts for review instead of silently deleting points.
- **UI**: Follow workspace `../UI_GUIDELINES.md` strictly (tokens, transparent canvas, dual-effect `useAnimatedPresence`, `@layer components` coarse media rules, left-placed drawer close button + `holdDrawerCapsule()`, separate `<Suspense>` per lazy drawer, no `Cmd/Ctrl+K` hijack).
