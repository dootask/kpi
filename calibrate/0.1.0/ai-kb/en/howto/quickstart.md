# Quickstart: Ledger Registration, Calibration Plans & Review

## 1. Register or Import Measuring Instruments
1. Open the **Calibration Control** workspace and click **New Instrument** or **Import CSV**.
2. Enter the unique instrument code (e.g., `CAL-SZ-0142`), type, measuring range (`0-150 mm`), resolution (`0.01 mm`), accuracy class, tolerance limits, location, owner, and criticality.
3. Bulk CSV imports decode UTF-8 BOM files, preserve leading zeros (e.g., `00142`), reject duplicate codes or duplicate `source_key` rows, and generate a downloadable error CSV for quick correction.

## 2. Calibration Plans & 30/7/1-Day Reminders
- Each active instrument has a calibration plan triggered by calendar cycle, usage count, or event.
- The system scans plans against the workspace business date and generates **30-day, 7-day, 1-day**, and **overdue** reminders, transitioning gauges due within 30 days to `due_soon`.
- Lent-out, inactive, lost, or sealed gauges can be paused without losing schedules or audit history.

## 3. Dispatch, Multi-Point Results & Quality Review
1. A metrology engineer creates a calibration job (internal or external) and records dispatch details including lab name and expected return date.
2. Upon return, record multi-point standard vs. measured readings, expanded uncertainty, unique certificate number, validity dates, and upload the PDF/image certificate.
3. A quality lead reviews and signs off. Optimistic locking guarantees that if two reviewers submit concurrently, only one succeeds.
