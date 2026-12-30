# Changelog

## 0.2.0
- Added Smart Task Import (`GET /api/timesheet/suggested-tasks` & `POST /api/timesheet/import-tasks`) to pre-fill weekly timesheet rows directly from DooTask active/recent tasks with relevance ranking, deduplication, and optional default hours.
- Added Project Budgets & Cost/Billable Rate Accounting (`project_budgets` table, `/api/budgets` CRUD, man-day budget progress bars, and CSV budget/financial columns).
- Added proactive deduplicated Bot Alerts when a project's cumulative logged hours hit the warning threshold or exceed 100% of budget, with automatic alert reset when budget is raised.

## 0.1.0
- Initial release of Timesheet & Workload plugin for DooTask.
- Added live Timer Bar with server-side persistence across reloads.
- Added Weekly Timesheet grid with natural week navigation, row management, previous-week copy, and approval workflow.
- Added Approvals center for administrators with batch approve/reject, unlock, and real-time menu badge counts.
- Added Team Workload dashboard and Cross-Project Man-Day reports with one-click CSV export.
- Added Bot notifications and scheduled missing-timesheet reminders.
