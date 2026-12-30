# Access Review Plugin Agent Notes

- **AppID**: `access-review` (A-type flat version layout under `0.1.0/`)
- **Backend**: MoonBit 1.0 Native (`src/backend/`, SQLite WAL, single binary `/app/server`, zero runtime external dependencies)
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI (`src/frontend/`, base `/apps/access-review/`, pre-compressed `.br` and `.gz`)
- **Explicit Exclusion**: Do NOT implement or register host global search (`search:`) protocol metadata or callbacks.
- **Core Invariants (AR-01 ~ AR-07)**:
  - AR-01: Snapshot preview/commit flags terminated accounts, ownerless service accounts, and expiring external accounts without auto-deleting them; ownerless accounts enter an explicit anomaly/unclaimed queue before campaign start.
  - AR-02: Strict self-review prohibition (including service accounts owned by actor). Without substitute reviewer assignment, self-review items remain blocked and never auto-retain.
  - AR-03: High-risk entitlements cannot be batch-retained; two-stage decision conflicts route to the conflict queue and never generate revocation tasks before independent resolution.
  - AR-04: Dual-path inherited permissions require ALL inheritance paths removed and verified against a complete snapshot before `verified`; removing only one path results in `failed`.
  - AR-05: Review coverage rate and revocation completion rate are tracked separately; closing a campaign with unverified revocations returns 422 with blocking items.
  - AR-06: Permission drift generates supplemental reviews without mutating the original campaign denominator; partial snapshots evaluate out-of-scope missing grants as `unknown`, never `verified`/`revoked`.
  - AR-07: Expired time-boxed exceptions generate exactly one deduplicated supplemental review; IT executors cannot verify their own executions; auditors are read-only; AI callers cannot invoke `H`-classified endpoints.
- **Build & Test**:
  - Backend tests: `cd src/backend && ~/.moon/bin/moon test --target native`
  - Frontend build: `cd src/frontend && pnpm typecheck && pnpm build`
  - Docker image: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh . 0.1.0`
