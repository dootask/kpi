# Audit Evidence Checklist & AI Guardrails (FAQ)

## Audit Evidence Package Contents
1. Quality case header and external source references (source system, external ID, and version only).
2. Containment quarantine ledger and conservation release/scrap history.
3. Revisioned 5-Why / fishbone findings and controlled attachments (extension, magic-byte, size <= 20 MB, and scope verified).
4. CAPA actions with prerequisite dependency graph and all verification rounds (including failed rounds).
5. Append-only `case_events` audit log and UTF-8 BOM formula-safe CSV exports with timezone and caliber metadata.

## How Are Duplicate Complaints Handled?
Potential duplicates matching product and lot generate `duplicate_suggestion` links automatically **without auto-merging or discarding any original record**.

## Prohibited AI Actions
- **Allowed**: Read case status, summarize aging/metrics, draft 5-Why inquiry questions and CAPA action checklists, and inspect missing evidence.
- **Strictly Prohibited**: Deciding severity upgrades/downgrades, releasing quarantined stock, approving verification results, or closing cases on behalf of a human reviewer. All high-consequence actions must be confirmed in the workbench UI.
