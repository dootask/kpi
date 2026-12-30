# Changelog

## 0.1.0

- Initial release of Error Tracking (`errors`):
  - Lightweight JSON ingestion (`POST /ingest/v1/events`) with hashed project keys, Origin allowlist, 64 KB limit, `(project_id, event_id)` deduplication, and daily quota backpressure (`429`).
  - Strict pre-storage redaction stripping request bodies, query strings, cookies, authorization headers, Bearer tokens, JWTs, and password keys across DB, UI raw view, and CSV export.
  - Stack-frame fingerprinting preserving business error codes, manual merge/split, ignore rule templates, and offline SourceMap v3 resolution.
  - Deploy-sequence (`deploy_seq`) regression detection preventing late events from older releases from reopening fixed issues.
  - Storm-safe hourly counts separated from sample storage with independent retention cleanup.
  - Read-only redacted OpenAPI 3.1 specification and bilingual AI knowledge base.
