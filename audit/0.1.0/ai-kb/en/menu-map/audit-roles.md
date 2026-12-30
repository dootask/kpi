---
id: audit-menu-map-roles-en
locale: en
feature: role-navigation
related_tools:
  - getMe
  - getDashboard
  - listAuditProjects
  - listAuditFindings
last_verified: 2026-12-29
---

# Workspace Role Navigation and Quick-Start Map

## Role Prerequisites
- On launch, the app calls `getMe` and `getDashboard` to adapt navigation strictly to the caller's authorized roles.

## Navigation by Role
- **Head of Audit / Lead Auditor**:
  - **Plans & Projects**: Annual plans, project scoping, conflict declarations, approval, fieldwork start, handover, and closure.
  - **Workpapers**: Versioned populations, deterministic sampling, evidence requests, and workpaper authoring.
  - **Findings & Actions**: Draft/issue findings, assign actions, approve extensions, and reopen recurrences.
  - **Reports & Metrics**: Original-due-date metrics, formula-safe CSV exports, immutable reports, and audit trail.
- **Independent Reviewer**:
  - Reviews submitted workpapers in **Workpapers**, verifies submitted remediation evidence or signs risk acceptance in **Findings & Actions**, and freezes formal reports in **Reports & Metrics**.
- **Auditee**:
  - Lands directly on the dedicated **My Requests** view to upload multi-revision evidence and confirm or remediate assigned findings—internal workpapers and drafts are isolated.

## Demo Quick-Start
- Preloaded organization **Hailan Precision Manufacturing** (`Asia/Shanghai`) includes project `NS-2027-001` (100-row population CNY 1,200,000.00, 10 frozen samples with `CG-0088`, 3 workpapers, 2 findings, 3 actions with 1/3 original-due on-time rate) plus isolated R&D project `NS-2027-002`.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Sharing restricted workpaper evidence in group chats; host global `search:` protocol is intentionally disabled.
