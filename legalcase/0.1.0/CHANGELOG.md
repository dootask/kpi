# Changelog

## 0.1.0 (2026-12-29)
- Initial release of Legal Case (`legalcase`) powered by MoonBit 1.0 Native single binary, SQLite WAL persistence, and React 19 SPA.
- Implemented automatic conflict-of-interest screening and compliance hold gate (`intake -> conflict_hold -> opened -> active -> pending_close -> closed`, plus `stayed` and `reopened`).
- Added statutory holiday calendar deadline calculation (`CN_STATUTORY`, `HK_STATUTORY`, `US_FEDERAL`, `WORKING_DAYS`, `CALENDAR_DAYS`), optimistic locking on concurrent deadline edits, mobile deadline acknowledgment, and automatic overdue escalation via outbox.
- Added immutable evidence registry with SHA-256 duplicate detection (preserving distinct provenance), privilege non-downgrade enforcement, and audited attachment downloads.
- Added versioned legal document review workflow with immutable issued revisions and correction revisions.
- Added scoped short-lived external counsel portals strictly isolating internal strategy notes, with instant link revocation.
- Added mandatory case closing checklist verification, immutable read-only closing package generation, post-closure preservation event logging, saved filter views, CSV preview import, and privileged export authorization.
