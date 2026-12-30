# Changelog

## 0.1.0 (2026-05-06)
- Initial release of Warranty Service (MoonBit 1.0 Native + SQLite WAL + React 19 SPA).
- Added version-frozen warranty policies (`POST /policies`, `POST /policies/{id}/versions`) ensuring future policy revisions never retroactively mutate prior eligibility checks.
- Added covered assets registry with CSV preview/error-row validation and commit import.
- Added warranty claim lifecycle (`received → verifying → eligible/ineligible → authorized → in_repair → awaiting_customer → completed → closed`, plus `on_hold` / `reopened`).
- Added strict authorization quota conservation (`approved = used + cancelled + remaining`), repair action revisions with test/waiver enforcement, strict 1-to-1 replacement serial binding, and customer confirmation closure gates.
- Added automatic 90-day repeat fault detection and escalation without merging original claims.
- Added fixed closed-claim denominator warranty analytics, formula-safe CSV exports, re-authorized SHA-256 deduplicated attachments, local notification outbox with retry, idempotency keys, saved views, and read-only AI brief generation.
