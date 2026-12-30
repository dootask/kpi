# Quality Management System (QMS)

End-to-end closed-loop quality nonconformance and CAPA workbench built for manufacturing, engineering, and quality teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Quality Management System (QMS) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Nonconformance & Triage**: Register issues from incoming/process inspection, customer complaints, supplier findings, internal audits, or manual reports. Automatic duplicate suggestions preserve every original record without silent merging.
- **Immediate Containment & Quantity Conservation**: Freeze lots, hold releases, or quarantine WIP with mandatory scope objects. S1/S2 severe cases automatically generate containment tasks; quarantined, released, scrapped, and remaining quantities strictly conserve.
- **5-Why & Fishbone Root Cause Evidence**: Record structured 5-Why chains, fishbone categories, measurement readings, interview notes, and revisioned evidence attachments with strict magic-byte and scope checks.
- **CAPA with DAG Dependency Control**: Plan Corrective, Preventive, Document Change, and Training actions with acyclic prerequisite graphs (cycle detection blocks circular dependencies). All active CAPA actions must complete before effectiveness verification.
- **Effectiveness Verification & Independent Closure**: Freeze sample size, observation window, and pass threshold before recording results (`pass + fail + invalid = observed`). Failed verifications preserve prior evidence and automatically return the case to `actioning`. Closure requires an independent quality reviewer distinct from the reporter.
- **SLA Escalation, Metrics & Audit Exports**: Monitor open aging, recurrence rate, on-time closure rate, and verification failure rate across factories and suppliers. Export UTF-8 BOM formula-safe CAPA tables and audit packages.
