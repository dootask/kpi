# Changelog

## 0.1.0

- Initial release of Product Analytics workspace.
- Added privacy-first self-hosted collection script (`/sdk/pa.js`) and ingestion endpoint (`/collect/v1/events`) with consent gates, domain allowlist, path templatization, bot/internal traffic filtering, and `site_id + event_id` deduplication.
- Added 30-minute idle sessionization, ordered non-consecutive per-session funnel analysis, and first-visit Day-1 / Day-7 cohort retention matrix.
- Added historical daily rollup CSV import isolated from raw events, Right to Erasure deletion with re-aggregation, dual-condition traffic drop alerts, and k-anonymity (`< 10` sessions) frozen share & embeddable reports.
