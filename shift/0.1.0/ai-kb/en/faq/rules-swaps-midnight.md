---
id: shift-faq-rules-en
locale: en
feature: shift-rules
related_tools:
  - getCoverage
  - getReports
  - listSwapRequests
  - generateRosterPreview
last_verified: "2026-12-29"
---

# FAQ: Midnight Splitting, Two-Gate Swaps & Coverage Denominators

## 1. How are overnight shifts (e.g. 22:00–06:00) attributed across days?
Overnight shifts are split strictly using the store timezone (e.g. `Asia/Shanghai`). A `22:00–06:00` shift with `0` break minutes attributes `2.0h` to `work_date` (22:00–24:00) and `6.0h` to `work_date + 1` (00:00–06:00). Any break minutes are deducted proportionally.

## 2. Why didn't the roster change after both employees agreed to a swap?
Swaps follow `requested → accepted → approved → applied`. Target colleague acceptance moves the request to `accepted` without altering assignments. Assignments are swapped atomically only after a supervisor approves and conflict/qualification checks pass.

## 3. What are the report denominators and CSV leading-zero rules?
- **Coverage Rate**: `Σ min(assigned + approved_temp, required) / Σ required`.
- **Absence Rate**: `absent_records / total_verified_attendance_records`. Actual hours are export-only and never write to payroll.
- **CSV Export**: Includes UTF-8 BOM, statistical scope and store timezone header, CSV formula-injection guard, and leading-zero preservation for employee codes (e.g. `00101`).
