---
id: flags.navigation.menu-map.en
title: Feature Flags Navigation and Workbench Map
type: menu-map
feature: flags
scope: end-user
locale: en
aliases:
  - Where is the rule evaluation simulator
  - Where can I create SDK tokens and check pull freshness
  - How to convert overdue cleanup flags into workspace tasks
related_tools: [getDashboard, listFlags, getClientFreshness]
related_pages: [application]
prerequisites:
  - Feature Flags app opened from the workspace application center
negative:
  - Feature Flags does not expose public anonymous share links or guest QR codes
last_verified: v1.11.0
---

# Feature Flags Navigation and Workbench Map

The header persistently displays the environment switcher (`Dev` / `Staging` / `Prod`) alongside four primary tabs. Selecting `Prod` highlights the header and displays a production safety banner.

## Primary Views
- **Flags**: Displays environment KPIs (Active, Pending Review, Kill Switch On, Cleanup Due), search and filters, and a responsive flag list. Click any flag to open the right drawer for rule editing, prerequisites, progressive rollout scheduling, cross-environment rule copy, and kill switch actions. Header shortcuts open **New Flag**, **Simulate**, and **Import / Export**.
- **Segments**: Manage reusable attribute-based segments (`AND`/`OR` condition groups plus explicit include/exclude subject lists) scoped to the active environment.
- **Releases**: Review pending production changes with structured field diffs and sample impact previews, browse full revision history with one-click rollback, and inspect the append-only audit log.
- **SDK & Health**: Create and revoke read-only environment SDK tokens (plaintext shown once), copy Go and TypeScript SDK snippets, monitor client pull freshness and ETag 304 hit ratios, review 30-day anonymous hit distributions and unused flag alerts, and launch prefilled workspace cleanup tasks for overdue flags.
