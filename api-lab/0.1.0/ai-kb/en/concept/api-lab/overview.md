---
id: api-lab.overview.concept.en
title: Variable Priority, Zero-Persistence Secrets & Execution Boundaries
type: concept
feature: api-lab
scope: end-user
locale: en
aliases:
  - What is the variable inheritance order in API Lab
  - Are personal tokens saved on the server
  - How does browser direct differ from whitelisted server forward
related_tools: [getMe, listCollections, getRequestSchema]
related_pages: [application]
prerequisites:
  - API Lab is installed in the workspace
negative:
  - The server has no personal secrets table and never persists or echoes private tokens
  - Arbitrary proxying, network scanning, and dynamic script execution are strictly forbidden
  - AI assistants have read-only access and never trigger live HTTP calls
last_verified: v1.11.0
---

# Variable Priority, Zero-Persistence Secrets & Execution Boundaries

API Lab helps engineering teams collaborate on authorized internal APIs with strict credential isolation and predictable execution paths.

## Variable Inheritance Order
When resolving `{{variable}}` placeholders prior to execution, values are layered from lowest to highest precedence with explicit provenance badges:
1. **Environment Public Defaults (Lowest)**: Non-sensitive shared parameters (such as `api_version` or `tenant_id`) plus empty key-only declarations for secret slots.
2. **Personal Local Values (Middle)**: Credentials provided by the engineer strictly inside browser memory, isolated per `envId`. Switching environments never leaks values across environments, and clearing history purges memory immediately.
3. **Ad-hoc Request Override (Highest)**: Single-run overrides scoped only to the current dispatch without mutating shared templates.

## Zero-Persistence Secret Redline
- Auth type declarations (`None` / `Bearer` / `API Key` / `Basic`) are completely decoupled from secret values.
- Before persisting requests, shared examples, collection exports, execution history, or audit logs, the backend forcefully intercepts and redacts `Authorization`, `Cookie`, `X-API-Key`, `password`, `secret`, and `token` fields.

## Browser-Direct Default vs Whitelist Server Forward
- **Browser Direct (Default)**: Dispatches directly from the browser via `fetch` + `AbortController` without platform session cookies. When blocked by CORS, API Lab clearly explains the restriction and stops without silently proxying.
- **Admin-Whitelisted Server Forward**: Administrators may explicitly enable server forwarding for a registered base URL. The forwarder enforces exact scheme/host/port matching, blocks 3xx redirects and unregistered internal/metadata IPs, caps responses at 2 MB / 30s, and streams auth headers strictly in memory with zero persistence.
