# Permit to Work (`permits`) Plugin Workspace Guide

- **Plugin ID**: `permits` (local AppStore ID `community_kuaifan_permits`)
- **Stack**: MoonBit 1.0 Native single-binary backend (`src/backend`, SQLite WAL + `_moonbit-kit`) + React 19 / Vite / Tailwind v4 SPA (`src/frontend`)
- **Base Path**: `/apps/permits/` (API prefix `/apps/permits/api`, stripped by Nginx trailing-slash proxy to `/api`)
- **Global Search Policy**: Explicitly does NOT implement the platform `search:` global search protocol; queries use explicit filters (`project`, `area`, `type`, `status`, `from`, `to`).

## Architecture & Key Paths
- `config.yml`, `0.1.0/config.yml`, `0.1.0/docker-compose.yml`, `0.1.0/nginx.conf`, `0.1.0/openapi.yaml`, `0.1.0/ai-kb/`
- `src/backend/`: `types.mbt`, `domain.mbt`, `db.mbt`, `db_ops.mbt`, `dootask.mbt`, `router.mbt`, `backend_test.mbt`, `cmd/server/main.mbt`
- `src/packages/plugin-kit/` & `src/packages/dootask-tools/`: synced from `../_moonbit-kit`
- `src/frontend/`: React 19 SPA with host theme/language/capsule/safe-area integration, dual-effect `useAnimatedPresence`, left-aligned drawer close buttons, and A4 print stylesheet

## Common Commands
- Backend tests: `export PATH="/home/coder/.moon/bin:$PATH" && cd src/backend && moon test --target native`
- Frontend check & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Image build: `/home/coder/.gemini/config/plugins/dootask/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/permits 0.1.0`
- Local compliance gate: `python3 /home/coder/.gemini/antigravity-cli/brain/ac616bc7-3ac4-4b5a-a983-c6c5c7b9f7d1/scratch/check_plugin.py permits`
