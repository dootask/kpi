---
id: risk-menu-map-roles-en
locale: en
feature: risk-roles
related_tools:
  - listRisks
  - getRiskHeatmap
  - listControlRuns
  - listRiskAlerts
last_verified: 2026-12-29
---

# Risk Control Role Views and Workspace Navigation

## Role Entry Map
| Role | Primary Tabs | Core Responsibilities & Related Tools |
|---|---|---|
| Business Risk Owner (e.g., Xu Lan) | Risk Register, Assessment & Heatmap, Responses & Settings | Register risks, submit self-assessments, track responses (`listRisks`, `getRiskHeatmap`) |
| Control Executor (e.g., Sun Yue) | Control Execution | Execute periodic controls and submit evidence revisions (`listControlRuns`) |
| Independent Reviewer / Approver (e.g., Han Jing) | Assessment & Heatmap, Control Execution, Responses & Settings | Independently review assessments, test controls, verify responses, approve acceptances |
| Risk Administrator / Committee | All five tabs | Publish matrix versions, merge duplicate risks, monitor alerts (`listRiskAlerts`), export packs |

## Quick Demo Entry
- Seeded workspace **Chengchuan Foods · Supply Chain** includes `FX-001 Single-Source Core Packaging Supplier` (Inherent 20 / Residual 8), `FX-002 Peak-Season Raw Material Disruption`, a shared backup-supplier control, and KRI "Single-Source Procurement Ratio".
- An isolated Finance-domain user sees only Finance-domain records with zero Supply Chain leakage.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: System configuration administrator privileges do not automatically grant read access to restricted business domains.
- **Counterexample**: Cross-domain risk requests return a neutral `404`.
