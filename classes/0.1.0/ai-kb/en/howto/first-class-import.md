---
id: classes-howto-first-class-import
locale: en
feature: class-enrollment
related_tools:
  - createTeachingClassDraft
  - listTeachingClasses
  - listTeachingResources
last_verified: "2026-12-29"
---

# Quick Start: Creating Classes, Capacity Checks & CSV Imports

## Role Prerequisites
- Class drafts (`createTeachingClassDraft`): academic staff or authorized assistants (drafts require human review before enrollment).
- Student creation, enrollments, transfers, and opening balance imports: authorized human operators only.

## Steps
1. Call `listTeachingResources` to inspect campuses, room capacities, teacher qualifications, and course standard minutes (e.g. Shanghai Piano Room A capacity 4, standard 45 min).
2. Call `createTeachingClassDraft` with `{"code":"CL-P01","name":"Junior Piano Foundation A","course_id":"crs_piano_45","campus_id":"cmp_sh","default_room_id":"rm_sh_a","default_teacher_id":"tch_qinyu","capacity":4}`.
3. Register students with minimal required details and verified guardian scope, or run CSV import preview and commit once all rows validate cleanly.
4. Enroll students into the class; the server enforces both class capacity and room capacity so a 5th student in a 4-seat class is rejected with `409`.

## Expected Outcome
- Class and enrollment records are persisted transactionally with immutable audit events.
- Guardian contact fields remain redacted unless the caller holds explicit guardian-viewer authorization.

## Failure Recovery
- Failed CSV batches never create partial official records. Fix highlighted rows and re-run preview/commit with a fresh idempotency key.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Bypassing independent reviewer approval for opening hour balances.
- **Counterexample**: Demo entries like "Lin Xiaohe / Guardian 138****1001" are synthetic; never import unmasked personal data of real minors into test sandboxes.
