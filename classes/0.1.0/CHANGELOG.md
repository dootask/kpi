# Changelog

## 0.1.0

- Initial release of Class Scheduling workbench powered by a single-binary MoonBit 1.0 Native backend and React 19 SPA.
- Multi-campus, classroom capacity, teacher qualification, student & guardian minimal-privacy isolation, and class enrollment/transfer capacity checks.
- Half-open `[start, end)` scheduling with cross-campus travel buffer enforcement, DST non-existent/ambiguous local time guard, and transactional serialization.
- Minute-precision hour packages and immutable ledger with non-negative balance protection, `settlement_pending` retry idempotency, exact original-package reversal on correction (expired packages reverse to restricted balance without silent renewal), leave/makeup anti-double-charge, institution cancel reversal, and separated available/frozen/expired sub-accounts.
- Five dedicated views: Weekly Schedule, Classes & Students, Attendance & Consumption, Leave & Makeup, and Hours & Reports.
- Bilingual UI (zh/en), OpenAPI 3.1 contract, and mirrored bilingual AI knowledge base (`ai-kb`).
