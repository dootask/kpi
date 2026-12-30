# Changelog

## 0.1.0

- Initial release of **Subcontract Collaboration** (`subcontract`).
- Added full subcontract order lifecycle (`draft -> invited -> confirmed -> in_progress -> partially_received -> received -> closed`, plus `on_hold` / `cancelled`), frozen revision snapshots, and mandatory vendor re-confirmation on drawing change requests.
- Added carton-level shipment dispatch and receiving with box uniqueness locking, idempotent duplicate-box protection, immutable original shipped quantities, overage/shortage/mixed-lot/damaged-packaging exception tracking, and strict quantity conservation (`ordered = shipped + remaining`, `shipped = ok + ng + short + pending`).
- Added quality disposition workflow (`rework`, `reship`, `concession`, `return`), restricted vendor collaboration share grants (SHA-256 digest storage, uniform 404 on expiry or revocation), watermarked drawing attachment control, UTF-8 BOM formula-safe CSV exports, and supplier scorecards strictly denominated by closed orders.
