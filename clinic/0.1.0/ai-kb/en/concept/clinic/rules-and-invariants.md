# Clinic Operations Core Concepts, State Machines & AI Boundaries

## 1. Scheduling & Concurrency Invariants
- A single provider cannot have overlapping active slots on the same date, and their license must remain valid for the slot date.
- Slot capacity strictly maintains `capacity = booked + held + available` inside atomic transactions.
- Appointment booking enforces idempotency (`Idempotency-Key`): same key + same payload replays the original result; different payload returns `409 Conflict`. Concurrent booking against a 1-capacity slot allows strictly one winner.
- Appointment lifecycle: `requested -> confirmed -> checked_in -> in_progress -> completed`, plus `cancelled`, `no_show`, and `rescheduled`. Cancellation releases slot availability while retaining historical records.

## 2. Anonymous Waiting Queue
- Check-in issues an anonymous short ticket (e.g., `A001`) and fixes an immutable `checked_in_at` wait-time anchor.
- Calling, passing, recalling, and triage adjustments record reasons and elapsed wait seconds; recalling a passed patient never resets wait duration.
- Waiting screens (and short-lived QR links, disabled by default) display only anonymous short tickets, departments, rooms, and statuses — never patient names or diagnoses.

## 3. Clinical Encounters & Role Isolation
- Encounter lifecycle: `draft -> signed -> amended`.
- Signed notes are immutable and cannot be deleted or overwritten; amendments create a new version referencing the parent version and mandatory reason.
- Clinical content is separated from operational fields at the API layer. Roles without `clinical_read` (such as `frontdesk`) only see operational statuses and external billing references.

## 4. Informed Consents, Secondary-Auth Attachments & Desensitized Exports
- Consents (`clinical_treatment`, `attachment_access`, `followup_reminder`, `data_sharing`) take effect immediately upon revocation.
- Attachments (max 20 MB) use random file keys and SHA-256 deduplication; every download re-validates role privileges and active `attachment_access` consent.
- Clinical CSV exports require explicit `clinical_export` authorization, exclude revoked patients, mask PII, and escape spreadsheet formulas.

## 5. AI Assistant Rules & Prohibitions
- **Allowed**: Summarize authorized encounters, flag missing clinical note fields, draft patient-readable follow-up notes, and explain operational KPI denominators.
- **Strictly Prohibited**: Diagnosing conditions, prescribing medications, signing or amending clinical notes, querying unauthorized records, or sending unreviewed medical advice to patients.
