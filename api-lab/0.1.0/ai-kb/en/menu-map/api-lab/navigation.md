---
id: api-lab.navigation.menu-map.en
title: API Lab Workspace Navigation & Feature Map
type: menu-map
feature: api-lab
scope: end-user
locale: en
aliases:
  - Where do I open API Lab
  - Where to configure environment variables and whitelist forwarding
  - Where to manage static Mocks and request history
related_tools: [getMe, getDashboard, listCollections, listMockCoverage]
related_pages: [application]
prerequisites:
  - API Lab is installed in the workspace
negative:
  - Shared links and ?embed=1 views require login and expose read-only redacted documentation only
last_verified: v1.11.0
---

# API Lab Workspace Navigation & Feature Map

Open **API Lab** from the workspace Application Center. The immersive top bar continuously displays the active environment badge (with a production alert marker) and execution mode (`Browser Direct` or `Whitelist Forward`).

## Primary Tabs
- **Collections**: Split-pane desktop layout with collection/folder/request tree on the left and request/response workbench on the right (mobile switches smoothly between tree and bench). Includes OpenAPI/Postman import, redacted JSON export, printable API docs, batch folder move and variable rename, revision diff and restore, login-gated read-only QR/embed sharing, group contract notifications, and task creation.
- **Environments**: Manage dev, staging, production, and custom base URLs; edit public variable defaults and secret slot names; enter personal in-memory secret values isolated per environment; toggle admin-whitelisted server forwarding per registered base URL.
- **Mock**: Manage isolated `/mock/{namespace}/*` static Mock routes, route priority indicators, lifecycle states (`draft` / `active` / `paused` / `expired`), named scenarios, access keys, rate limits, daily quotas, and coverage summary.
- **History**: Inspect your personal 7-day / 200-entry redacted execution history and workspace audit events, with one-click cleanup that also purges in-memory personal secrets.
