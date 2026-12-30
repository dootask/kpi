---
id: vuln-menu-map-security-owner-roles
locale: en
feature: navigation-and-rbac
related_tools:
  - getMe
  - listVulnSystems
  - listVulnInstances
  - getVulnMetrics
last_verified: "2026-12-29"
---

# Role Navigation Map and Access Control Boundaries

## Role Prerequisites
- On launch, the client calls `getMe` to resolve effective role (`security_admin`, `security_ops`, `system_owner`, `fixer`, `verifier`, `auditor`, `viewer`) and authorized system IDs.

## Workbench Tabs
1. **Imports**: Upload/paste CSV, JSON, or SARIF 2.1.0 reports, preview redactions and bad rows, and inspect committed scan history.
2. **Instances**: View authorized vulnerability instances with in-app filtering (`/` focuses filter input), inspect redacted asset locators, and open the right-hand detail drawer for lifecycle actions.
3. **Remediation**: Manage multi-instance remediation plan drafts/activations and work through the active remediation & recurrence queue.
4. **Retest & Exc**: Perform dual-person independent verification for `pending_retest` items and review/revoke false positives and time-bound risk acceptances.
5. **Trends & Policy**: Review MTTR, original-SLA on-time rate, per-system breakdown, SLA policy settings (admin), and redacted audit events.

## Privacy & Security Guardrails
- All list counts, single-object reads, attachments, CSV exports, and AI tool calls enforce identical server-side system-scope filtering; unauthorized IDs return neutral `404`.
- Global workspace `search:` protocol is intentionally disabled to prevent leakage of vulnerability locators.
