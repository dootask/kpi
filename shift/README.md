# Staff Shift (`shift`)

Frontline staff scheduling workspace built with **MoonBit 1.0 Native** + **SQLite (WAL)** + **React 19 + Vite + Tailwind CSS v4**.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Staff Shift (`shift`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights
- **Store Rules & Qualifications**: Store timezones, operating hours, minimum rest intervals, max consecutive hours, and shift-start qualification expiry checks.
- **Immutable Versioned Rosters**: `draft → review → published → active → closed` lifecycle, fair-rotation dry-run auto-fill preview, explicit gap confirmation before publishing, and versioned snapshots.
- **Midnight-Crossing Split**: Shifts such as `22:00–06:00` automatically split net hours across calendar days in the store's timezone.
- **Two-Gate Shift Swaps**: Target colleague acceptance (`requested → accepted`) does not mutate assignments until supervisor approval (`accepted → applied`).
- **Attendance & CSV Handoff**: Confirm actual attendance with deduplicated evidence uploads (≤20 MB) and export handoff CSVs preserving leading zeros and timezone scope (export-only, never writes directly to payroll).
- **Strict Permission Isolation**: Employees only see and act on their own shifts, swaps, and attendance; resigned accounts lose future access while historical snapshots remain intact.
