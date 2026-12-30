# Planogram & Store Audit

Retail merchandising standard and store display audit workspace built as a single static Go 1.25 binary with an embedded React 19 + Vite SPA and SQLite persistence.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Planogram & Store Audit Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Store, Fixture, Shelf & Slot Millimeter Modeling**: Model stores by type and region, define fixtures with width/height/depth (mm), shelf clear heights and usable widths, and non-overlapping slot coordinates. Products missing verified dimensions are explicitly marked `unverified`.
- **Versioned Planograms & Capacity Checks**: Design planogram versions with item placements, orientations, facing counts, target quantities, required flags, and adjacent conflict rules. Validate shelf width capacity (`sum(facings * oriented_width + gap) <= usable_width_mm`), slot width, height/depth fit, and dimension verification before publishing.
- **Non-Overlapping Store Assignments & Schedules**: Preview and assign approved planograms to stores/fixtures with strict transaction-level overlap blocking. Routine new versions never mutate in-flight visits.
- **Store Visits, Local Offline Queue & EXIF-Stripped Evidence**: Execute slot-by-slot audits against a frozen planogram version, capture overview and detail photos with normalized `0..1` box annotations, queue photos locally under weak networks (user-scoped 100 MB budget), and strip sensitive EXIF/GPS metadata on derived thumbnails and exports.
- **Emergency Withdrawal & 409 Conflict Protection**: Withdrawing an active planogram pauses affected visits; stale offline submissions return HTTP `409 Conflict` (`plan_withdrawn` / `visit_paused`) while preserving local unsynced drafts until explicitly reassigned.
- **Remediation, Independent Verification & Dual Compliance Metrics**: Separate raw visit compliance from post-fix compliance. Missing evidence on required slots is marked `unverified` (never counted as pass). Only headquarters-approved exemptions exclude a slot from the applicable denominator. Fix verification strictly rejects self-verification (`verifier_id != fix_submitter_id`).

## Architecture

- **Backend**: Go 1.25 (`CGO_ENABLED=0`), standard `net/http`, `database/sql`, pure-Go SQLite (`modernc.org/sqlite`) with WAL & foreign keys enabled, image re-encoding thumbnail generator with EXIF stripping, ZIP/CSV streaming exports.
- **Frontend**: React 19, TypeScript, Vite 7, Tailwind CSS v4, interactive local SVG planogram editor with equivalent accessible slot table & keyboard navigation, Radix UI overlays with host safe-area collision padding.
