---
id: errors.overview.concept.en
title: Error Tracking Concepts - Fingerprinting, Storm Sampling, and Deploy-Seq Regression
type: concept
feature: errors
scope: end-user
locale: en
aliases:
  - how does error grouping work
  - why is total event count higher than stored samples
  - how does deploy_seq regression detection work
  - what ingestion protocol is supported
related_tools: [getDashboard, listIssues, getIssueTrend]
related_pages: [application]
prerequisites:
  - Signed into the workspace with access to at least one project
negative:
  - Does not claim full Sentry wire-protocol compatibility
  - Does not perform general log aggregation, APM tracing, or session replay
  - Does not fetch remote SourceMaps over the network
last_verified: v0.1.0
---

# Error Tracking Core Concepts

Error Tracking aggregates application exceptions into actionable issues with strict pre-storage privacy redaction and deploy-sequence regression tracking.

## 1. Stable Stack Fingerprinting
Each accepted event is grouped using a SHA-256 fingerprint derived from **error type + business error code + top 3 normalized `in_app` frames**:
- Dynamic noise such as UUIDs, hex addresses, and numeric order IDs is normalized away.
- Explicit business error codes (e.g., `ERR_ORDER_409`, `ERR_PAY_502`) are preserved so distinct business failures stay separate.
- Framework frames (`node_modules/`, `runtime/`, `net/http/`) are deprioritized. Manual merges store mappings in `fingerprint_map` so future events continue routing to the target issue.

## 2. Storm-Safe Counting vs. Sample Storage
Hourly rollups (`hourly_counts`) and detailed samples (`event_samples`) are intentionally decoupled:
- Every accepted event increments the exact issue total and hourly bucket count (e.g., 1,000 unique events with the same stack yield an exact count of `1000`).
- Sample storage is rate-limited per issue per hour, so total events can safely exceed stored sample count during storms.

## 3. Monotonic Deploy-Sequence Regression
Every release receives an incrementing integer `deploy_seq`. Regression checks strictly compare `deploy_seq` rather than sorting version strings lexicographically.
