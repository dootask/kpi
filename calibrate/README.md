# Calibration Control

Manage measuring instruments, gauges, calibration schedules, laboratory certificates, out-of-tolerance (OOT) impact assessments, and pre-use checks in one unified workspace.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Calibration Control Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Instrument Ledger & Specifications**: Maintain unique instrument codes, types, measuring ranges, resolution, accuracy classes, tolerance limits, locations, owners, and criticality. Import legacy assets via UTF-8 BOM CSV with leading-zero preservation and duplicate detection.
- **Automated Schedules & 30/7/1-Day Reminders**: Trigger calibration plans by fixed calendar cycle, usage count, or event. Pause plans for lent-out, inactive, lost, or sealed gauges while preserving reasons and audit history.
- **Internal & External Calibration Workflow**: Track dispatch, external laboratory details, expected return dates, multi-point standard vs. measured values (`error = measured - standard` with unit conversion & frozen rounding), uncertainty, unique certificate numbers, non-reversed validity periods, and PDF/image certificate uploads.
- **Out-of-Tolerance (OOT) Quarantine & Impact Assessment**: Automatically block new usage logs when a gauge fails calibration, collect every usage record since the last passing calibration, generate an append-only impact assessment for product re-inspection, and enforce quality lead sign-off for temporary release or re-qualification.
- **QR Label Print & Scoped Scan View**: Print pagination-safe calibration labels with QR codes. Scanning exposes only authorized status, expiry, and restriction fields without leaking internal cost or audit data.
- **Overdue & Annual Audit Reports**: Break down overdue counts, overdue days, and out-of-tolerance rates by department and instrument type, with formula-safe CSV audit exports.
