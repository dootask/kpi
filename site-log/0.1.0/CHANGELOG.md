# Changelog

## 0.1.0

- Initial release of Site Log (MoonBit 1.0 Native single-binary backend + React 19 SPA frontend).
- Implemented full SQLite WAL schema, collaborative daily log lifecycle (`draft -> submitted -> reviewed -> locked` / `returned`), post-lock amendments, authorized severe weather stoppages, unit-normalized material deliveries, deduplicated photo evidence with secondary download auth, weekly reports, offline queue sync, and UTF-8 BOM CSV import/export.
