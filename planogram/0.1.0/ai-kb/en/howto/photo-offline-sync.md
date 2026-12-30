---
id: planogram-howto-photo-offline-sync
locale: en
feature: visit-photo-offline
related_tools:
  - getDisplayVisit
last_verified: 2026-12-29
---

# Store Visit Photo Evidence, Offline Queue, and Withdrawal Conflicts

## Role Prerequisites
- Roles: Store Executor, Store Manager, or Regional Supervisor within authorized scope.

## Steps
1. Open the visit task and call `getDisplayVisit` to review the frozen planogram version, slot targets, and sync state.
2. Record actual facings, slot results (`pass`, `fail`, `not_applicable`), and upload overview/detail photos with optional normalized `0..1` box annotations.
3. Under weak networks, drafts and pending photos are stored locally per authenticated account (default 100 MB budget) with visible synced/unsynced indicators.
4. Reconnect and submit; the server re-verifies identity, required photo evidence, and planogram version status.

## Input & Expected Outcome
- Input: `{"id": "visit-sh-001"}`
- Expected: Frozen version details, slot checks, EXIF-stripped thumbnail URLs, and honest `captured_source` tags (upload timestamps are never disguised as on-site capture timestamps).

## Failure & Recovery
- **409 Withdrawal Conflict**: If HQ withdraws v1 while offline, submission returns `409 Conflict` (`paused`), preserves local drafts, and never auto-passes under v2. Reassign explicitly to continue.
- **Quota Full**: When local queue reaches 100 MB or workspace storage quota is full, uploads are rejected transparently without false submission; clear synced items to reclaim space.
- **Account Switch**: Local offline caches are strictly isolated per user ID.

## Prohibited Actions & Redacted Example
- AI must never fabricate on-site compliance conclusions from photos; no photo is uploaded to external recognition services.
- Redacted example: Derived thumbnails and exported reports omit GPS EXIF fields and device serial numbers.
