# Changelog

## 0.1.0

- Initial release of Calibration Control (`calibrate`) powered by a single-binary MoonBit 1.0 Native backend, SQLite WAL storage, and React 19 + Tailwind v4 SPA.
- Added instrument ledger and metrology specification management with UTF-8 BOM CSV import preview, leading-zero preservation, duplicate detection, and formula-safe error export.
- Added time/usage/event calibration schedules with 30/7/1-day due reminders and plan pause/resume for lent-out, inactive, lost, or sealed gauges.
- Added internal and external calibration job workflow with multi-point exact error calculation (`measured - standard`), unit conversion, unique certificate validation, non-reversed validity checks, magic-byte PDF/image upload guard, and optimistic-lock concurrent review protection.
- Added automatic out-of-tolerance (OOT) quarantine, usage-check blocking, append-only impact assessments over the full window since last passing calibration, quality-lead temporary release, pagination-safe QR label printing, scoped scan verification, and overdue/annual audit CSV reporting.
