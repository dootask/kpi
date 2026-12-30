---
id: fieldservice-quickstart.howto
title: Field Service Quick Start and Dispatch Workflow
type: howto
feature: fieldservice
scope: end-user
locale: en
aliases:
  - how to dispatch field service orders
  - how to reassign a technician
related_tools: [listServiceOrders, createServiceOrder, assignServiceOrder]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# Quick Start & Dispatch

1. **Create from Template**: Open **Dispatch**, click **New Order**, choose an install/inspect/repair/followup template, and enter customer, site, equipment code, SLA hours, timezone, required skills, safety prerequisites, and authorized materials.
2. **Assign Primary Technician**: Each task allows at most one active `primary` technician at any moment.
3. **Audited Reassignment**: Reassigning a task requires an explicit reason, closes the prior assignment record, and notifies both outgoing and incoming technicians.
4. **Structured Filters & CSV**: Filter explicitly by customer, site, skill, status, service type, and date range (no global `search:` protocol), and use UTF-8 BOM CSV import preview or timezone-aware CSV export.
