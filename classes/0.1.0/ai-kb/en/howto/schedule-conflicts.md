---
id: classes-howto-schedule-conflicts
locale: en
feature: scheduling
related_tools:
  - previewTeachingSchedule
  - listTeachingSessions
last_verified: "2026-12-29"
---

# Recurring Schedules, Half-Open Conflicts, Travel Buffers & DST Rules

## Role Prerequisites
- Schedule preview (`previewTeachingSchedule`): academic schedulers and authorized calculation tools.
- Schedule commit, publish, reschedule, and substitution: authorized academic staff via UI review.

## Steps
1. Call `previewTeachingSchedule` with class, campus, room, teacher, IANA timezone, start/end timestamps, and repeat count.
   Example: `{"class_id":"cls_p01","campus_id":"cmp_sh","room_id":"rm_sh_a","teacher_id":"tch_qinyu","timezone":"Asia/Shanghai","start_at":"2027-03-01T01:00:00Z","end_at":"2027-03-01T01:45:00Z","repeat_weeks":1}`.
2. Review conflict explanations and suggested available slots:
   - **Half-open `[start, end)`**: 09:00-09:45 followed immediately by 09:45-10:30 is allowed; 09:30-10:15 is rejected.
   - **Cross-campus travel buffer**: Assigning the same teacher across Shanghai and Suzhou with less than 90 minutes gap is blocked.
   - **DST safety**: Non-existent spring-forward times (e.g. `2027-03-14T02:30` in `America/New_York`) or ambiguous fall-back times without an explicit UTC offset return `422` instead of silently shifting.
3. Commit with the returned `preview_digest`; SQLite serialized transactions ensure concurrent bookings for the same room allow only one winner.

## Expected Outcome
- Committed sessions preserve the exact UTC window previewed, and publishing freezes the roster and consumption policy.

## Failure Recovery
- On `409` conflict, pick one of the returned conflict-free candidate slots or assign another qualified instructor/room.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Claiming global optimal auto-scheduling or silently shifting invalid DST timestamps.
- **Counterexample**: Exposing unrelated students' full personal data in conflict messages (return redacted conflict type and time window only).
