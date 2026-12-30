---
id: errors.troubleshooting.faq.en
title: FAQ - Late Release Events, Pre-Storage Redaction, and Sample Purging
type: faq
feature: errors
scope: end-user
locale: en
aliases:
  - why did an old release error not reopen a fixed issue
  - will purging samples erase trend charts
  - are authorization headers or cookies ever stored
  - what do 413 and 429 ingestion errors mean
related_tools: [getIssueTrend, getRedactedSample, compareReleases]
related_pages: [application]
prerequisites:
  - Signed into the workspace
negative:
  - Plaintext ingest keys cannot be recovered once closed; rotate the key instead
  - Stripped request bodies and auth headers are discarded permanently before storage
last_verified: v0.1.0
---

# Error Tracking Troubleshooting FAQ

## 1. Why did a late event from an older release not trigger a regression?
Regression detection compares integer `deploy_seq` values instead of string sorting. If an issue is marked resolved in `v2.0.0` (`deploy_seq=3`) and a late event arrives from `v1.9.0` (`deploy_seq=2`) or even a lexicographically larger legacy release `v9.0.0-legacy` (`deploy_seq=1`), `deploy_seq < 3` ensures it only updates historical release counts without reopening the issue. Only `deploy_seq >= 3` triggers `regressed`; unversioned events are flagged for manual review.

## 2. What happens if an event includes Authorization headers, Cookies, or query tokens?
Pre-storage redaction removes request bodies, URL query strings, cookies, `Authorization`/`X-API-Key` headers, Bearer tokens, JWTs, and password key-values before anything is written to SQLite. No secret values exist in the database, raw redacted view, or CSV exports.

## 3. Do trend charts disappear after purging event samples?
No. Samples default to 14-day retention while hourly aggregates default to 90 days. Triggering **Purge All Samples** deletes rows from `event_samples` only; `hourly_counts` trends and total issue counts remain completely intact.

## 4. Why did ingestion return 413, 429, or 200 deduped?
- **413 Payload Too Large**: Event exceeded the 64 KB single-event cap.
- **429 Too Many Requests**: Project daily quota reached; apply client backoff.
- **200 deduped**: Duplicate `(project_id, event_id)` was ignored to prevent double counting.
