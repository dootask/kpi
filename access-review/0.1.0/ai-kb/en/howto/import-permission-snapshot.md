---
id: access-review-howto-import-snapshot-en
locale: en
feature: import-permission-snapshot
related_tools:
  - previewPermissionSnapshot
  - previewImport
last_verified: 2026-12-29
---

# Importing Multi-Principal Permission Snapshots and Anomaly Pre-Checks

## Role Prerequisites
- System owners, campaign owners, IT executors, and verifiers can preview snapshots (`previewPermissionSnapshot` / `previewImport`); committing an immutable snapshot (`commitPermissionSnapshot`) requires authorized human submission through the UI.

## Steps
1. Prepare a UTF-8 BOM CSV containing `source_key`, `external_account_id`, `principal_type` (`employee`, `external`, `service_account`, `orphan`), `employment_status`, `resource_key`, `permission_key`, `risk_level`, and `grant_path` (include one row per inheritance path).
2. Declare export completeness honestly: set `isComplete: true` only for full system exports; set `isComplete: false` with `coveredDepartments` for partial exports.
3. Run `previewPermissionSnapshot` to inspect bad rows, terminated employees (e.g., Gu Feng), ownerless service accounts (e.g., `svc-report-demo`), expiring external consultants (e.g., Bai Lan), and multi-path grants.
4. Once `errorRows` is zero, submit the snapshot through the UI to freeze it.

## Example Input & Expected Output
- **Input**: Preview `ERP-DEMO` snapshot `Q1-BASE` including Gu Feng's dual paths `group:采购组` and `group:历史导出组`.
- **Expected**: Returns `terminatedCount: 1`, `orphanCount: 1`, `expiringCount: 1`, `autoDeletedCount: 0`, and `multiPathGrants`.

## Failure Recovery
- If `422 CREDENTIAL_FIELD_FORBIDDEN` is returned, strip any `password`, `secret`, or `token` columns before re-uploading. Deduplicate any repeated `source_key` rows before committing.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Importing passwords, private keys, or tokens; auto-deleting anomalous accounts; assuming missing rows mean revoked access.
- **Counterexample**: A CSV header containing `password_hash` is immediately rejected at preview time before any record is persisted.
