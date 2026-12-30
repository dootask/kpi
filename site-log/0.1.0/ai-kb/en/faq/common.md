# FAQ & AI Safety Boundaries

## Why can't locked logs be edited directly?
Locked logs preserve legal and audit integrity. Corrections must be appended via post-lock amendments showing amendment date, original date, old/new values, reason, and approver.

## How are duplicate photos and weak networks handled?
Field uploads include `deviceId` and `deviceSeq` for idempotent retry, plus SHA-256 digest checks to prevent uploading the same photo twice as filler. Offline queues sync drafts in sequence order, while submitting, reviewing, authorizing weather stoppages, and locking require live online verification.

## What can AI do vs. what is prohibited?
- **Allowed**: Read authorized logs/reports, turn voice notes into unconfirmed draft entries, detect missing fields or photo gaps, and summarize open obstacles.
- **Prohibited**: AI must never auto-submit, approve, authorize weather stoppages, lock logs, or fabricate site records on behalf of staff.
