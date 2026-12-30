## 0.1.0

### Added

- **Payslips**: employees view their own issued payslips with earning/deduction breakdown and net pay; administrators issue a payslip per employee/month (gross, deduction, line items, note), overwriting on re-issue.
- **Money in cents**: all amounts stored and computed as integer cents; display/CSV layer converts to yuan.
- **Salary item templates**: reusable line-item sets with optional default amounts, applied in the issue form and batch import.
- **Status workflow**: draft → issued → revoked, with re-issue and back-to-draft; employees only see issued payslips.
- **Scheduled issue**: schedule a payslip for a future time; a built-in per-minute scheduler auto-issues and notifies. Issue-now / cancel supported.
- **Batch issue from Excel/CSV**: spreadsheet import with downloadable template, employee matching by user ID / email / name, inline preview validation (≤500 rows), and draft/issue/schedule. Batch list with live per-status counts and sign-off state.
- **Notifications**: auto bot direct message on issue/re-issue; editable notification template with placeholders; note-with-notification; reminders and an "unviewed" list with one-click batch reminders.
- **Read tracking**: opening a payslip records the view time for admin visibility.
- **Sign-off with handwritten signature** and optional feedback; re-issue resets the sign-off.
- **View password**: optional global password that hides amounts until entered (server-side redaction + verification), stored as a salted hash.
- **Watermark**: tiled "confidential · name · date" overlay on employee payslip details and exports.
- **Stats dashboard**: monthly KPIs (headcount, count, gross/deduction/net, average net), month-over-month deltas, and line-item distribution.
- **Cost alerts**: monthly total-cost cap and per-person net cap, shown as banner, in-dashboard, and on-issue alerts.
- **Exports**: single/whole-month payslip PDF + print, bank disbursement CSV, payroll voucher PDF, and salary certificate PDF (watermarked where applicable).
- **Permissions**: administrators chosen via the install-time "Administrator" field; empty means everyone is an admin.
