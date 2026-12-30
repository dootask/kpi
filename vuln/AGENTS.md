# Vulnerability Management (`vuln`) — Project Guide

## Overview
- **App ID**: `vuln` (local community deployment ID: `community_kuaifan_vuln`)
- **Version**: `0.1.0`
- **Backend**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `embed`, `modernc.org/sqlite` WAL + FK)
- **Frontend**: React 19 + TypeScript + Vite 7 + Tailwind CSS v4 + Radix UI + `@dootask/tools` 3.x
- **Base Path**: `/apps/vuln/`
- **Global Search**: Intentionally NOT implemented (`search:` protocol is NOT registered or exposed).

## Key Invariants
1. Purely defensive vulnerability management — no built-in scanner, no outbound URL fetching during report import, no exploit payloads or usable credentials stored.
2. Multi-source deduplication by `(workspace_id, domain_id, asset_id, definition_id, location_hash)` with concurrent-safe transaction UPSERT; merge/split preserves all observations and writes `identity_aliases`.
3. Partial scans (`is_complete_scope=false`) never mark instances resolved; complete scans with coverage proof only create retest suggestions. Final verification requires `verifier_id != fix_submitter_id`.
4. Priority downgrade requires reason and never clears overdue flags or pushes back `original_sla_due`; approved extensions preserve `original_sla_due` for on-time rate denominator.
5. `accepted_risk` and `false_positive` never count toward `resolved` or MTTR; expired `accepted_risk` returns to `triaged`; reopening increments `cycle_no` and preserves prior cycle durations and `first_seen`.
6. Strictly enforces system-scoped RBAC (unauthorized objects return neutral 404, zero leakage in lists/metrics/exports/AI).

## Build & Verify
```bash
# Backend unit & invariant tests
cd src/backend && go test -v ./...

# Frontend typecheck & production build
cd src/frontend && pnpm typecheck && pnpm build

# Docker image build
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/vuln 0.1.0

# Upload & install locally
/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/vuln 0.1.0 kuaifan
doo app install community_kuaifan_vuln
```
