# Frequently Asked Questions

## Can system administrators view my 1-on-1 records, search hits, or review reports?
No. Strict two-party access control is enforced on every read, write, search, review report, and export endpoint. Non-participants—including system administrators—receive `403 Forbidden` on pair/session endpoints, and global search / team health strictly aggregate only your own authorized pairs.

## Do review reports or Markdown minutes ever include Private Notes?
Never. Both annual/stage growth review reports (Markdown copy and A4 PDF print) and single-session Markdown exports strictly exclude all personal private notes so they are safe for performance reviews and promotion packets.

## Does Team Health expose other managers' teams or direct reports' private notes?
Never. The team health endpoint strictly queries only active pairs where `manager_id == current user` and never reads or returns any private notes.

## Will resubmitting a Pre-Meeting Async Check-in create duplicate agenda topics?
No. Each check-in prompt syncs into agendas using an idempotent key (`checkin:q0`, `checkin:q1`, `checkin:q2`) and merges into the session summary using delimited markers, so resubmissions update existing synced items cleanly in place.

## How can I track overdue or rolled-over action items across all my 1-on-1s?
Open the top-level **Actions** tab and use the quick filter pills (**All / Mine / Partner / Rolled-Over / Overdue**) to filter commitments across all your pairs and jump directly into the source session.
