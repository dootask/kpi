# Site Log Concepts & Field Standards

Site Log provides an auditable daily construction log and weekly reporting workspace for project managers, site engineers, supervisors, and labor teams.

## Key Invariants

1. **One Primary Log Per Project Per Local Date**: Collaborative draft edits merge cleanly and increment the version; stale versions return `409 Conflict` while preserving user input.
2. **Strict Lifecycle**: `draft -> submitted -> reviewed -> locked`, with `returned` branching back to a new draft revision.
3. **Non-Negative Measurements**: Headcounts, labor hours, equipment hours, material deliveries, progress quantities, and stoppage minutes cannot be negative.
4. **Verified Progress & Unit Normalization**: Progress quantities must bind a unit, building/floor area, and verification source reference. Material deliveries preserve original unit and deterministically normalized base unit (`t -> kg`, `m³ -> L`, `m -> mm`, `bag(50kg) -> kg`).
5. **Authorized Weather Stoppage**: Severe weather stoppage orders require administrator, project manager, or configured weather-stop authorizer privileges.
6. **Supervision Observations**: Standardized logging for side-station checks, witness sampling, concealed acceptance, and verbal directives.
7. **Deduplicated Photo Evidence**: Enforces magic-byte validation, `(deviceId, deviceSeq)` idempotency, SHA-256 duplicate digest blocking, and secondary authentication + project scope check on file download.
8. **Post-Lock Amendments**: Locked logs reject direct overwrites; corrections append formal amendment records labeled with both amendment date and original log date.
9. **Weekly Report Denominators**: Explicitly displays recorded log days vs calendar days, open obstacles, progress variance, stoppage totals, and photo coverage gaps (< 3 photos/day).
