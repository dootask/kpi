# Webhook & DevOps Hub (`webhook-hub`) — Engineering Notes

## Layout & BasePath
- AppID: `webhook-hub`
- Image: `dootask/webhook-hub:0.4.1` (keep `0.1.0/`, `0.2.0/`, `0.3.0/`, `0.3.1/`, `0.4.0/` immutable; release new versions under `0.4.1/`+)
- BasePath: `/apps/webhook-hub/` (aligned across `src/frontend/vite.config.ts`, `src/backend/types.mbt`, `0.4.1/nginx.conf`, `0.4.1/config.yml`, `0.4.1/openapi.yaml`)
- Runtime: Single-process **MoonBit 1.0 Native** binary (`/app/server`) serving `/api/*`, `/hooks/*`, `/api/in/*`, and the **React 19 + Vite 7 + Tailwind v4 SPA** (`/app/public`) on port `3000`, with SQLite WAL at `/app/data/webhook-hub.db` (100% schema-compatible with `0.1.0`–`0.3.1` for in-place upgrades).
- Distroless runtime (`gcr.io/distroless/cc-debian12`) bundles `libssl.so.3` & `libcrypto.so.3` so `moonbitlang/async/http` outbound HTTPS webhooks verify TLS certificates against `/etc/ssl/certs/ca-certificates.crt`.

## Critical Conventions
1. **DooTask Server Paths**: All `DooTaskClient` calls MUST include `/api/` prefix (e.g. `/api/dialog/lists`, `/api/dialog/group/adduser`, `/api/dialog/msg/sendtext`, `/api/project/lists`, `/api/project/task/add`). `config.yml` `permissions` MUST NOT include `api/` prefix.
2. **Security Redlines**:
   - All 10 built-in inbound templates (`github`, `gitlab`, `gitea`, `sentry`, `prometheus`, `jenkins`, `yunxiao`, `aliyun_cms`, `tencent_monitor`, `generic`) use constant-time HMAC-SHA256 / HMAC-SHA1 / Secret Token verification via `dootask/plugin_kit`.
   - Outbound HTTP/HTTPS webhooks strictly call `@plugin_kit.check_ssrf_url(url, block_private=true)` and return HTTP `400` for loopback/private/cloud-metadata URLs.
   - Connector lists mask secrets (`secretMasked`, omitting plaintext `secret`); delivery logs redact sensitive request and outbound headers (`Authorization`, `X-Webhook-Secret`, tokens, cookies).
   - Except `/api/health`, public inbound endpoints (`/hooks/:slug`, `/api/in/:slug`), and one-time signed `/api/downloads/:token`, all `/api/*` routes require `Authorization: Bearer <token>` and return `401` otherwise. Missing `/assets/*` returns `404`.
3. **Auto Language**: Follow `?lang={system_lang}` + `@dootask/tools` `getLanguage()` / `onLanguageChange()` (`zh*` -> `zh`, else `en`). Never render a manual language switcher.
4. **Host Alignment**: Transparent `body`, `html.style.colorScheme` synced with theme, DooTask green primary tokens, capsule + safe area CSS variables via `host-layout.ts` (never CSS `env()`), centralized `onNativeBack`, `dialog.confirm` for destructive/critical actions, `openUserCard` on user chips, `collisionPadding` on Radix popovers/selects, smooth enter/exit transitions with frozen exit content, and 0 native `<select>`.
