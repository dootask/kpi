---
id: fieldservice-states-and-checkin.concept
title: Task State Machine, Check-In Trust, and Material Conservation
type: concept
feature: fieldservice
scope: end-user
locale: en
aliases:
  - field service statuses
  - gps check-in trust level
  - material conservation formula
related_tools: [getDashboard, getSlaMetrics]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# States, Check-In Trust & Material Conservation

## Task Lifecycle
`draft → assigned → en_route → on_site → working → pending_customer → completed`, with branches `cancelled` and `revisit_required`.

## Check-In Trust & Chronology
- Strictly enforces `arrival_at >= depart_at` and `leave_at >= arrival_at`. Manual timestamps require a reason.
- Duplicate arrival events are deduplicated idempotently.
- When GPS is unavailable, technicians may use photo or customer OTP fallback with an explicit reason; the check-in is marked `low` trust.

## Material Conservation
Every part obeys `authorized + approved_extra = used + returned + remaining`. Consumption above authorized quota creates a `pending_approval` draft rather than silently booking excess stock.
