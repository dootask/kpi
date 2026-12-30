# Safety Incident Plugin (`safety`)

Full-stack MoonBit 1.0 Native + React 19 + Vite SPA plugin for field safety incident management (Batch 14).

## Stack & Layout

- **Packaging**: Flat A-type plugin layout (`config.yml`, `0.1.0/`, `src/`, `.build.yml`).
- **Backend**: MoonBit 1.0 Native single binary (`src/backend/`) using `moonbit-community/sqlite3`, `moonbitlang/async`, and inlined `_moonbit-kit` (`src/packages/plugin-kit`, `src/packages/dootask-tools`).
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + Lucide (`src/frontend/`), built to `dist/` with `.gz` and `.br` precompression.
- **Database**: SQLite WAL mode with foreign keys enabled (`DATA_DIR/safety.db`), storing `incidents`, `incident_people`, `incident_people_acl`, `evidence`, `scene_controls`, `investigations`, `root_causes`, `corrective_actions`, `verifications`, `regulatory_packets`, `projects`, `workhour_records`, `incident_addenda`, `severity_changes`, `audit_logs`, `idempotency_keys`, `notification_dedup`.

## Domain Invariants

- **No global `search:` protocol**: Listing and analytics use explicit query filters only (`project_id`, `severity`, `incident_type`, `status`, `date_from`, `date_to`, `crew_name`).
- **Privacy isolation**: `incident_people` PII is isolated from `incidents` and gated by `SAFETY_MEDICAL_HR_USER_IDS` / `incident_people_acl`. Standard roles receive masked summaries; dashboards and exports are always anonymized.
- **Emergency dispatch**: `severity === 'emergency'` auto-creates an urgent `isolation` task in `scene_controls` and fires deduplicated notification.
- **Severity governance**: Upgrading requires factual basis (`severity_reason`); downgrading requires Safety Manager / Admin role + `downgrade_approval_note`.
- **Verification & closure**: `verifications` (`pass`/`fail`/`waived`) require a reason; `fail` automatically reopens the corrective action and transitions the incident to `reopened`. Closing requires all actions verified/waived and an independent reviewer (`closed_by !== reporter_id`).
- **Post-close immutability**: Closed incidents reject direct edits (409) and only accept append-only `incident_addenda` versions or explicit `reopen`.
- **Metrics denominator**: Missing project workhours yield `null` / `"—"` for TRIR and near-miss rate—never `0`.

## Local Commands

```bash
export PATH="/home/coder/.moon/bin:$PATH"
cd src/backend && moon test --target native
cd src/frontend && pnpm typecheck && pnpm build
```
