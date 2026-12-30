# Changelog

## 0.1.0

- Initial release of Clinic Operations (`clinic`) built with Go 1.25 + SQLite WAL + React 19 SPA.
- Implemented provider schedules, concurrent-safe slot booking, appointment lifecycle & rescheduling, anonymous waiting queue calls & waiting screen, draft/signed/amended clinical encounters with vitals, patient consent management, secondary-auth deduplicated attachments (up to 20 MB), follow-up outbox reminders, CSV preview import, and desensitized operational/clinical exports.
