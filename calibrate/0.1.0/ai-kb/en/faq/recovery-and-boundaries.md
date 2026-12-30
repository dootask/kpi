# Recovery, Report Definitions & AI Assistant Boundaries

## 1. Common Errors & Recovery
- **Duplicate Certificate Number (409)**: Verify whether the certificate was already recorded; laboratory revisions require a distinct certificate number.
- **Concurrent Review Conflict (409)**: When two quality leads submit a review simultaneously, only the first succeeds; refresh to view the recorded decision.
- **Usage Blocked on Quarantined Gauge (409)**: Expected interlock for failed or quarantined gauges. Request a scoped temporary release from a quality lead if emergency use is justified.
- **Restoring Retired Instruments**: Administrators or quality leads may restore a retired instrument with a documented reason; re-calibration is required before normal release.
- **CSV Leading Zeros & Formula Protection**: Always use UTF-8 BOM CSV exports; cells starting with `=`, `+`, `-`, or `@` are neutralized against spreadsheet formula injection.

## 2. Overdue & Annual Audit Report Definitions
- **Overdue Days**: Calculated in the workspace timezone (`asOfDate - nextDueDate`).
- **Out-of-Tolerance Rate**: `failedReviewedJobs / totalReviewedJobs` within the selected audit year.
- Exports include statistical scope notes, timezone, and department/type aggregations.

## 3. AI Assistant Boundaries
- **Allowed**: Read-only queries, cycle optimization suggestions from historical drift trends, and drafting impact assessment notes or re-inspection checklists.
- **Prohibited**: AI must never mark an instrument as passed/calibrated, extend certificate validity dates, lift quarantine, or issue temporary releases. All consequential actions require human confirmation in the UI.
