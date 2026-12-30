# Recovery & Troubleshooting FAQ

## 1. Partial CSV Import Failures & Duplicate Source Keys
- Import preview classifies every row as `valid`, `duplicate_source_key`, `duplicate_code`, or `error`.
- Download the Error CSV to inspect exact row numbers and messages. Committing inserts only valid rows and skips duplicates cleanly.

## 2. Review Timeout or Rejection
- If Quality, Manufacturing, or Cost rejects a revision, it returns automatically to `draft` with the reviewer comment preserved in the audit trail.
- Non-effective revisions in `reviewing` or `approved` status may be withdrawn back to `draft` by engineers; effective revisions cannot be withdrawn.

## 3. Effectivity Overlap or Concurrent Activation (HTTP 409)
- Concurrent activation attempts are serialized in an atomic transaction with optimistic `version` checks so only one succeeds while the second receives `409 Conflict`.
- If dates overlap an active revision at the same factory, adjust the effective dates or explicitly confirm superseding the prior revision in the UI.

## 4. Alternative Material Errors & Cost Visibility
- Every alternative group must contain exactly one primary item; violations raise `ALT_GROUP_NO_PRIMARY` or `ALT_GROUP_MULTIPLE_PRIMARY`.
- Unit costs and cost rollups are visible exclusively to Administrator and Cost Engineer roles; all other roles receive masked cost fields and cost-redacted CSV exports.
