# Clinic Operations (`clinic`)

Outpatient clinic operations workbench for scheduling, waiting queue management, clinical encounters, follow-up reminders, and desensitized operations analytics.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Clinic Operations (`clinic`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Providers & Concurrent-Safe Slots**: Manage departments, clinician licenses, visit durations, late grace periods, and cancellation policies. Slot capacity strictly enforces `capacity = booked + held + available` with zero overlap for the same provider.
- **Appointments & Rescheduling**: Lifecycle `requested -> confirmed -> checked_in -> in_progress -> completed` plus `cancelled`, `no_show`, and `rescheduled`. Cancellation releases slot availability while preserving the historical record.
- **Anonymous Waiting Queue & Triage**: Check-in anchors an immutable wait-time timestamp (`checked_in_at`). Call, pass, recall, and triage actions log reasons and preserve elapsed wait time. Public waiting screen shows only anonymous short ticket numbers.
- **Clinical Encounters & Immutable Versioning**: Auto-saving clinical drafts with offline recovery, vitals tracking, formal signing (`draft -> signed -> amended`), and append-only amendments referencing parent version and reason.
- **Least-Privilege Separation & Consents**: Clinical content is separated from operational status at the API layer. Patient consents govern attachment downloads (secondary authorization + SHA-256 deduplication, max 20 MB) and desensitized clinical exports.
- **Follow-ups & Operations Metrics**: Multi-channel follow-up reminders backed by an idempotent outbox with retry, CSV preview import with line-level validation, and operations KPIs with fixed denominators and timezone metadata.

## Boundaries

Does not manage pharmacy/drug inventory, medical insurance settlement, external e-prescription transmission, inpatient wards, or host global search (`search:`).
