# Internal Audit (`audit`) Plugin Agent Memory

- **AppID**: `audit` (`dootask/audit:0.1.0`, route `/apps/audit/`)
- **Backend**: MoonBit 1.0 Native (`src/backend/`) + SQLite WAL (`PRAGMA foreign_keys = ON`) + vendored `src/packages/plugin-kit` & `src/packages/dootask-tools`
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 (`src/frontend/`)
- **Protocol**: App Protocol v2 (`require_version >= 1.11.0`), OpenAPI 3.1 (`0.1.0/openapi.yaml`), bilingual `0.1.0/ai-kb/{zh,en}/`. Explicitly does **NOT** register host global `search:` protocol.

## Key Business Invariants
1. Deterministic sampling (`SPLITMIX64-v1`) produces identical unique source keys for identical `(population_id, method, seed, sample_size)`. Appending rows produces population v(N+1) without mutating earlier frozen sample sets.
2. Separation of duties: `lead_id != reviewer_id`, `workpaper.performer_id != reviewer_id`, `action.owner_id != verifier_id`, conflicted users cannot be reviewer.
3. Original-due-date on-time remediation rate: `verified_within_original_due / due_effective_by_original_due`. Extensions preserve `original_due` and never inflate on-time rate; risk acceptance is counted separately.
4. Project closure returns HTTP 422 with `blockingItems` if no report is released or any finding remains open. Abort is blocked once report is released.
5. Strict auditee & domain isolation across lists, counts, exports, downloads, and AI reads.

## Commands
- Backend tests: `cd src/backend && moon test --target native`
- Frontend build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `docker build -t dootask/audit:0.1.0 -f src/Dockerfile src`
