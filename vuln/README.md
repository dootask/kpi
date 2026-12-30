# Vulnerability Management

Defensive vulnerability lifecycle management workbench for security operations, system owners, remediation engineers, and independent verifiers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Vulnerability Management Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Import & Normalization**: Preview and commit CSV, JSON, and SARIF 2.1.0 static-analysis reports with strict nesting/size guards, bad-row isolation, automatic secret/token redaction, and zero outbound URL fetching.
- **Deduplication, Merge & Split**: Separate vulnerability definitions from affected instances; deduplicate multi-source observations by system + stable asset key + rule + location fingerprint; support merge preview and mis-merge splitting with audit aliases.
- **Triage & Frozen SLA**: Present original CVSS vector/score alongside local business priority and offline KEV tags. Freeze original SLA deadlines per cycle; priority downgrades never erase overdue status, and approved extensions preserve the original baseline.
- **Remediation Collaboration**: Group multi-instance remediation plans, assign system-scoped owners, link external workspace tasks without replacing vulnerability state, and track blockers.
- **Independent Retest & Exceptions**: Partial scans never auto-close instances. Complete scans with coverage proof generate retest suggestions that still require dual-person independent verification (`verifier != fix submitter`). Manage time-bound risk acceptance and false positive exceptions with automatic expiry back to triage.
- **Metrics & Desensitized Exports**: Track open, overdue, recurrence cycles (`cycle_no`), expiring exceptions, and MTTR (resolved cycles only; exceptions and false positives excluded). Formula-safe CSV exports omit raw secrets and unredacted internal paths.
