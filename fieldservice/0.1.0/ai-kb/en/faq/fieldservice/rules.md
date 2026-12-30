---
id: fieldservice-signoff-sla-offline.faq
title: Rejection Revisit, SLA Definitions, Offline Sync, Report Revisions, and AI Boundaries
type: faq
feature: fieldservice
scope: end-user
locale: en
aliases:
  - customer rejected signoff
  - offline sync out of order
  - service report revision
  - can AI check in or sign
related_tools: [getServiceReport, getSlaMetrics, syncOfflineEvents]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# FAQ & Operational Boundaries

- **Rejection & Revisit**: Customer rejection requires a reason, marks the task `revisit_required`, and creates a linked revisit task.
- **SLA Metrics**: Tracks first response, arrival time, resolution time, first-time fix rate, and repeat visit rate. Overdue escalations merge alerts and support mute windows.
- **Offline Sync**: Events replay in strict `(deviceSeq, occurredAt)` order and deduplicate `(deviceId, deviceSeq)`. Sign-off, completion, extra-material approval, and report revisions require live online verification.
- **Immutable Report Revisions**: Finalized PDF snapshots are never overwritten; corrections create a new revision (`v2+`) and mark the prior version `superseded`.
- **AI Boundaries**: AI may draft checklists, summarize reports, and suggest reassignments, but must never check in for technicians, sign for customers, or approve extra materials.
