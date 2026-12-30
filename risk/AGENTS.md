# Risk Control (`risk`) Project Memory

## Architecture
- **Plugin ID**: `risk` (local AppStore ID `community_kuaifan_risk`)
- **Layout**: Flat v2 plugin directory (`0.1.0/`, `src/backend/`, `src/frontend/`, `src/packages/`)
- **Backend**: MoonBit 1.0 Native (`src/backend/`) using `moonbitlang/async`, `moonbit-community/sqlite3`, `dootask/tools/server`, `dootask/plugin_kit`
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + Lucide (`src/frontend/`, base `/apps/risk/`)
- **Runtime**: Single binary + precompressed `.br`/`.gz` SPA inside `gcr.io/distroless/cc-debian12` (`dootask/risk:0.1.0`)
- **Global search**: Explicitly NOT registered (`search:` omitted).

## Key Business Invariants (RI-01 ~ RI-06)
- **RI-01**: 5×5 matrix (`score = L * I`: 1–4 low, 5–9 medium, 10–16 high, 17–25 critical; multi-dimension impact uses `max`). Residual assessment requires valid passed control evidence before submission; assessor cannot self-review.
- **RI-02**: Shared control mapped to multiple risks generates a single `control_runs` record per `(control_id, period)`; control completion denominator counts unique control runs, never risk-control links.
- **RI-03**: KRI consecutive breach opens at most one active `alerts` episode per indicator; missing/unknown observations never trigger recovery and are not treated as 0; alert closes only when valid value satisfies recovery threshold; source_key prevents duplicate import episodes.
- **RI-04**: Risk acceptance never lowers heatmap score; expired acceptances are marked `expired` on background tick / startup sweep and create at most one review todo without infinite resend.
- **RI-05**: Publishing a new matrix version freezes effective date without recalculating historical approved assessments; cross-version heatmap/trend returns `methodologyChanged: true`.
- **RI-06**: Merging risk A→B preserves A's code as an alias and rejects reverse/cyclic merges (B→A or chain cycles); closing a risk is rejected (422) if active alerts or unverified responses remain; Finance domain users cannot see Supply Chain counts, risks, or heatmap cells.

## Commands
- Backend tests: `cd src/backend && moon test --target native`
- Frontend build: `cd src/frontend && pnpm typecheck && pnpm build`
- Docker build: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/risk 0.1.0`
- Local upload: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/upload_to_appstore.sh /home/coder/workspaces/dootask-plugins/risk 0.1.0 kuaifan`
- Nginx reload (locked): `flock /tmp/dootask-nginx-reload.lock bash -c 'sleep 2 && docker exec dootask-nginx-3bed84 nginx -s reload'`
