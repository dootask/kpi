# Document Vault (`paperless`) — Project Memory

## Overview
- **AppID**: `paperless` (Chinese: 票证归档 / English: Document Vault)
- **Layout**: Flat A-type plugin repository (`0.1.0/`, `src/`, `.build.yml`, `config.yml`).
- **Backend**: Go 1.25 (`CGO_ENABLED=0`), `net/http`, `database/sql` + `modernc.org/sqlite` (WAL mode, busy timeout 5000ms), `archive/zip`, `crypto/sha256`, custom CJK bigram + alphanumeric inverted index (`postings`) with short-term `page_text` fallback.
- **Frontend**: React 19 + Vite + Tailwind v4 + Radix UI + Lucide icons + QRCode, precompressed `.br` & `.gz` static assets served with `Accept-Encoding` negotiation.

## Hard Architectural Rules
1. **Auth & Scope**: Always authenticate via `Authorization: Bearer <app_token>` verified against host `users/info` (never trust client-supplied `x-user-id`). Enforce fond/department scope and security clearance (`public` < `internal` < `confidential` < `secret`) before counting, deduplicating, searching, or generating snippets.
2. **Blocking Invariants**:
   - 3-page document with 1 empty page displays `2/3`, supports manual/local OCR completion, and immediately rebuilds `postings`.
   - Low-clearance users searching a confidential/secret `cert_no` or checking duplicate SHA-256 receive zero hits / `duplicate: false` (zero existence leakage).
   - Registering/activating a new revision succeeds even when the old revision's physical original is checked out, and preserves the old active loan intact.
   - Bundle download (`/api/bundles/{id}/download`) re-authorizes every included document live on each request; revoking a role or `access_grant` after bundle creation causes download to fail with `403`.
   - Active `retention_holds` block archival/physical destruction (`409`); destruction requires an independent approver (`approver != requester`).
   - `confidential` and `secret` documents are strictly forbidden from external sharing (`403`); `?embed=1` is allowed only on low-security designated copies.
3. **UI Compliance**:
   - Follow workspace `UI_GUIDELINES.md`: semantic tokens only, transparent `body`, `useAnimatedPresence` dual-effect with `offsetHeight` flush + unmount guard, `@media (pointer: coarse)` inside `@layer components`, never hijack `Cmd/Ctrl+K`, right drawers with left-placed close button + `holdDrawerCapsule()`.
   - White-label neutral copy: never hardcode host brand names in user-facing UI, errors, docs, or changelog.

## Local Build & Test
- Backend tests: `cd src/backend && go test -race ./...`
- Frontend build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `docker build -t dootask/paperless:0.1.0 -f src/Dockerfile src`
