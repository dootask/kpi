# Client Hub (`client-hub`) Agent Guide

## Overview
- **Plugin AppID**: `client-hub` (local community AppID: `community_kuaifan_client-hub`, author `kuaifan`)
- **Version**: `0.1.0`
- **Backend**: 100% MoonBit 1.0 Native single binary (`src/backend/`), SQLite WAL persistence (`moonbit-community/sqlite3`), shared `@plugin_kit` and `dootask-tools` synced from `../_moonbit-kit/`.
- **Frontend**: React 19 + Vite 7 + Tailwind v4 + `@dootask/tools` 3.x (`src/frontend/`), base path `/apps/client-hub/`.
- **Layout**: Flat A-type plugin repository (`config.yml`, `logo.svg`, `.build.yml`, `0.1.0/`, `src/`).

## Build & Test Commands
- Backend tests: `cd src/backend && moon test`
- Backend release binary: `cd src/backend && moon build --target native --release cmd/server`
- Frontend typecheck & build: `cd src/frontend && pnpm typecheck && pnpm build`
- Docker image: `/home/coder/workspaces/dootask-skills/skills/create-plugin/scripts/build_image.sh /home/coder/workspaces/dootask-plugins/client-hub 0.1.0`
- Sync shared MoonBit kit: `/home/coder/workspaces/dootask-plugins/_moonbit-kit/sync_kit.sh /home/coder/workspaces/dootask-plugins/client-hub`

## Key Architectural Rules
- Follow `../UI_GUIDELINES.md` and `../LOCAL_DEV.md` strictly.
- Keep all end-user copy, error messages, README, CHANGELOG, and `ai-kb/` completely OEM white-label neutral.
- Passcode hashing uses salted SHA-256 verified with `@plugin_kit.constant_time_eq_str`.
- File uploads use `@plugin_kit.validate_upload`; external links use `@plugin_kit.check_ssrf_url`.
- Embedded public portals support `?embed=1`, `?hideHeader=1`, `?theme=light|dark`, `?lang=zh|en` and emit `dootask:client-hub:resize`.
