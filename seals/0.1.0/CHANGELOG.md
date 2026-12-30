## 0.1.0

- Initial release of **Seals & Stamping Ledger (`seals`)** for DooTask v2.
- Added multi-seal archive with custodian management, disable/loss freeze (`HTTP 409 SEAL_DISABLED`), and outing mutex transaction lock (`HTTP 409 SEAL_CHECKED_OUT`).
- Added dual-mode stamping requests (on-site & outing), multi-level approval workflow, atomic sequential annual stamping numbers (`SEAL-YYYY-NNNN`), and mandatory stamped-proof archiving gate (`HTTP 409 PROOF_REQUIRED`).
- Added Outing Tracker tab, periodic overdue return scanner (`run_periodic`), DooTask group/bot overdue alerts, live menu badges, A4 approval & receipt print view, immutable audit logs, and dual-sheet `.xlsx` export.
- Pre-seeded idempotent demo data (5 common corporate seals including 1 overdue outing, 5 full-lifecycle stamping requests, and audit records).
