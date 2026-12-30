# API Lab

Team API collaboration, schema inspection, controlled debugging, and isolated static Mock workbench for internal engineering and integration teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="API Lab Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Team API Asset Management**: Organize workspaces, collections (`draft` -> `shared` -> `archived`), folders, requests, favorites, revision history with JSON diff, and one-click restore.
- **OpenAPI 3.0/3.1 & Postman v2.1 Import**: Import JSON/YAML OpenAPI definitions (local `$ref` resolution only; remote `$ref` strictly rejected to prevent SSRF) and Postman Collection v2.1 subsets (scripts are never executed and explicitly listed as skipped), with `method + path` conflict preview.
- **Zero-Persistence Personal Secrets**: Strict variable inheritance (`Environment Public Defaults` -> `Personal In-Memory Values` -> `Ad-hoc Override`). Sensitive values remain strictly in browser memory per environment and are never persisted to the database, shared history, exports, or audit logs.
- **Browser-Direct Default + Admin-Whitelisted Server Forward**: Requests execute directly from the browser by default using `fetch` + `AbortController` without platform session cookies. When internal services cannot enable CORS, administrators can explicitly opt in a registered base URL for controlled server-side forwarding with strict host/port matching, SSRF blocking, no 3xx redirect following, and zero persistence of authorization headers.
- **Isolated Static Mock Engine**: Generate static Mock routes under `/mock/{namespace}/{path...}` from redacted examples with deterministic priority (exact static paths always beat parameterized templates), named scenarios (`X-Mock-Scenario`), controlled delay, optional access key hashing, rate limiting, and expiration enforcement (`410 Gone`).
- **Workspace Collaboration & AI Read-Only Integration**: Share read-only docs with login-protected links/QR codes or `?embed=1`, push contract changes to selected groups, create follow-up tasks, and expose read-only OpenAPI tools for AI assistants.
