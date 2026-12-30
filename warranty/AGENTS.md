# Warranty Service Plugin Agent Guide

- **Stack**: MoonBit 1.0 Native (`src/backend`, linked with inlined `src/packages/plugin-kit` and `src/packages/dootask-tools`), SQLite WAL, React 19 + Vite + Tailwind CSS v4 (`src/frontend`).
- **Boundaries**: Manages warranty policies, covered assets, claims, eligibility checks, repair/replacement authorizations, repair actions, 1-to-1 replacements, customer confirmations, and fixed-denominator closed-claim analytics. References external `returns` / `fieldservice` / `oms` IDs via explicit contract fields without reading private databases.
- **Explicit Non-Goal**: Does NOT implement the host global `search:` protocol. Claims support structured filters (`serial_no`, `claim_no`, `policy_id`, `status`, `region`, `supplier`, `date_from`, `date_to`, `repeat_only`) only.
- **AI Guardrail**: AI endpoints (`/api/claims/{id}/ai-brief`) are strictly read-only. AI must never automatically decide in-warranty status, approve replacements, or close claims.
- **Commands**:
  - Backend tests: `cd src/backend && moon test --target native`
  - Frontend check/build: `cd src/frontend && pnpm typecheck && pnpm build`
