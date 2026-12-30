---
id: vuln-howto-import-and-deduplicate
locale: en
feature: scan-import
related_tools:
  - previewVulnImport
  - previewImport
  - getVulnScan
last_verified: "2026-12-29"
---

# Multi-Source Scan Import, Redaction Preview, and Mis-Merge Splitting

## Role Prerequisites
- Preview validation (`previewVulnImport`) is available to security ops, system owners, and authorized AI assistants. Committing scan batches (`commitVulnScan`) is restricted to authorized human security personnel via UI confirmation.

## Steps
1. Prepare a CSV (UTF-8/BOM), JSON, or SARIF 2.1.0 static-analysis file containing `system_code`, `asset_external_key` (e.g., `oms-demo.invalid`), `rule_key`, and `component_location`.
2. In **Imports**, click **Import Scan**, enter a unique `external_run_key`, and honestly declare whether the scan is **Partial Scope** or **Complete Scope** (with coverage proof).
3. Run **Preview & Validate** (`previewVulnImport`) to inspect valid rows, isolated bad rows, secret redaction counts, and neutralized remote URL counts.
4. Confirm and commit in the UI; if distinct sub-components were mis-merged, use **Split Observations** in the instance drawer to partition observations cleanly with audit aliases.

## Sample Input
```csv
system_code,asset_external_key,rule_key,component_location,severity,cvss_score
OMS-01,oms-demo.invalid,DEMO-DEP-001,pom.xml:jackson-databind@2.15.2,high,8.1
```

## Expected Result
- Multi-source rows matching the same fingerprint merge into one instance with all observations preserved; re-committing the same `external_run_key` is idempotent with zero duplicate observations; remote URLs are replaced by `[EXTERNAL_URL_NOT_FETCHED]` with zero outbound HTTP calls.

## Recovery
- Payloads exceeding 32 JSON nesting levels, 10 MB, or 10,000 rows are rejected cleanly without creating partial records. Split large files and re-preview.

## Prohibited Actions
- Never fetch remote URLs embedded in reports, never store plaintext tokens or passwords, and never let AI commit scans or perform cross-system merges.
