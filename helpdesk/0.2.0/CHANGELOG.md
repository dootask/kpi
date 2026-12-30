# 0.2.0

- Added smart queue auto-assignment (`manual`, `round_robin`, and `least_loaded` strategies) with per-queue agent lists, automatic internal audit logs, real-time menu badge updates, and instant bot DM alerts to auto-assigned agents.
- Added bidirectional Ticket ↔ DooTask R&D Task linking: browse/search DooTask projects & tasks, bind existing tasks or quick-link by task ID, inspect live task completion/workflow status and assignees directly in the ticket detail drawer, open tasks natively via `openTask`, and unlink with native confirmation.
- Seamless idempotent SQLite schema migration preserving all existing v0.1.0 tickets, queues, and SLA policies.
