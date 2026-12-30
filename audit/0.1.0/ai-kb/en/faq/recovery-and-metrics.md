---
id: audit-faq-recovery-metrics-en
locale: en
feature: recovery-and-metrics
related_tools:
  - getAuditMetrics
  - getImport
  - getJob
last_verified: 2026-12-29
---

# FAQ: Extension Denominators, Handover, and Backup Verification

## Role Prerequisites
- Audit heads, lead auditors, and configuration administrators troubleshooting metrics methodology, staff departures, and recovery verification.

## Frequently Asked Questions
1. **Why did an approved extension not raise the on-time remediation rate to 100%?**
   On-time rate strictly uses the original due date denominator (`verified within original_due / due effective actions by original_due`). Extensions preserve `original_due` and are reported separately in `extendedActions`.
2. **How do we amend a released audit report?**
   Released report versions are immutable. Publish a new report version (`v2`) after independent review; `v1` and its locked evidence digests remain intact.
3. **How do we transfer an in-flight project when the lead auditor departs?**
   Use **Manage Project -> Lead Handover** to assign a new lead (distinct from the project reviewer) and optionally deactivate the departing user's binding, leaving a full audit event.
4. **How do we verify backup recovery and detect missing attachments?**
   Run **Settings -> Verify Integrity** to validate SQLite integrity and every attachment's SHA-256 checksum. Missing files report `FILE_MISSING` with expected digests for restoration.

## Input Example & Expected Output
- **Input**: Call `getAuditMetrics` or `getJob` for export/import job tracking.
- **Expected**: Transparent methodology, as-of date, and exact numerator/denominator values.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Directly editing SQLite tables to rewrite `original_due`, bypass review gates, or delete audit trail rows.
- **Counterexample**: Running raw SQL `UPDATE actions SET original_due = current_due` violates audit immutability guarantees.
