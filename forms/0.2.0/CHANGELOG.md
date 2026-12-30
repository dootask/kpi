# 0.2.0

- Added submission automation per form: automatically push formatted Markdown summary cards (with `.open-micro-app` deep-link button) to a selected DooTask group chat, and/or automatically create a DooTask task in a selected project with customizable title template (`{{form_title}}`, `{{submitter}}`, `{{receipt_code}}`, `{{field:<fieldId>}}`) and default assignees.
- Added per-option quotas (`quota`) for single choice, multiple choice, and dropdown fields with real-time remaining seat badges, disabled full options, and SQLite transaction-level overbooking prevention.
- Added unique human-readable submission receipt codes (`FM-YYYYMMDD-XXXX`) displayed on the success page with one-click copy, in response lists/drawers, bot notifications, and CSV exports.
- Preserved seamless SQLite migration from `0.1.0` without data loss.
