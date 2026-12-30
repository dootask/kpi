# SOP (Standard Operating Procedures) Plugin Agent Guide

## Stack & Architecture
- **Backend**: MoonBit 1.0 Native single binary (`src/backend/`) + SQLite WAL (`PRAGMA foreign_keys = ON`) + inlined `src/packages/plugin-kit` and `src/packages/dootask-tools`.
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI (`src/frontend/`), built to `src/frontend/dist` and served by the MoonBit backend with precompressed `.br`/`.gz`.
- **Plugin Layout**: Flat A-type package (`config.yml`, `logo.svg`, `README*.md`, `0.1.0/{config.yml,docker-compose.yml,nginx.conf,openapi.yaml,ai-kb/}`).
- **Global Search**: Explicitly NOT registered (`search:` protocol is intentionally omitted).

## Key Domain Invariants (SO-01 – SO-07)
1. **SO-01**: DAG step save detects cycles (returning cycle path); critical steps without `role_key` cannot validate/publish; author cannot review/approve own version.
2. **SO-02**: Version acknowledgement binds exact `(requirement_id, actor_id, content_digest)`; delegated signing is rejected; starting a run requires all mandatory roles staffed and acknowledged on the run's exact `version_id`.
3. **SO-03**: Out-of-range measurements (e.g. cold storage temperature 7℃ > 4℃) trigger exception branch & pause opening; critical steps cannot be skipped; both original abnormal measurement (7℃) and post-remediation measurement (3℃) are preserved as immutable revisions.
4. **SO-04**: Dual sign-off rejects same actor for execution and verification; revoked reviewer permissions are re-checked server-side on submit/review.
5. **SO-05**: Emergency version withdrawal transitions active runs to `paused` and blocks step submission/resume with `409` while preserving offline draft exportability for authorized users.
6. **SO-06**: Shift handoff acceptance requires active site/role assignment and exact version acknowledgement; post-completion corrections are append-only `run_amendments` without mutating original step records.
7. **SO-07**: Recurring schedules deduplicate on `(schedule_id, schedule_occurrence)` across restarts; completion rate denominator excludes cancelled runs (cancelled runs reported separately).

## Commands
- Backend tests: `cd src/backend && moon test --target native`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Build Docker image: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/sop 0.1.0`
- Local Nginx reload: `flock /tmp/dootask-nginx-reload.lock bash -c 'sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload'`
