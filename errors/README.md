# Error Tracking (`errors`)

A lightweight, privacy-first error tracking workspace designed for engineering and operations teams to aggregate application exceptions without digging through raw logs.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Error Tracking (`errors`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Strict Pre-Storage Redaction**: Automatically strips request bodies, query strings, cookies, `Authorization` / `X-API-Key` headers, Bearer tokens, JWTs, and password fields before anything reaches the database, raw preview, or CSV export.
- **Stable Stack Fingerprinting**: Groups exceptions by error type, normalized function names, and top `in_app` frames while scrubbing UUIDs, hex addresses, and random numeric IDs — preserving business error codes such as `ERR_ORDER_409`. Supports manual merge, split, and ignore rule templates.
- **Offline SourceMap v3 Resolution**: Upload minified release SourceMaps manually and map stack frames to original source files, lines, columns, and symbols completely offline without external network fetches.
- **Deploy-Sequence Regression Detection**: Tracks releases with a monotonically increasing `deploy_seq` instead of string sorting. Late-arriving events from older releases never reopen newly resolved issues; only same-release or newer deployments trigger `regressed`.
- **Storm-Safe Counting & Sampling Separation**: Accurate hourly counters (`hourly_counts`) record every accepted event even during error storms, while sample storage (`event_samples`) is rate-limited and independently purgeable without losing trend charts or total counts.
- **Workspace Collaboration**: Assign maintainers from the organization directory, send sanitized error summaries (category and count only) to team groups, create follow-up tasks with escaped minimal stack snippets, export formula-safe CSVs, and print weekly reports.

## Ingestion Scope

Uses a documented, minimal JSON ingestion protocol (`POST /ingest/v1/events`) with per-project hashed ingest keys, Origin allowlists, 64 KB single-event limits, `(project_id, event_id)` deduplication, and daily quota backpressure (`429 Too Many Requests`). It intentionally does not claim full Sentry wire-protocol compatibility, APM tracing, or session replay.
