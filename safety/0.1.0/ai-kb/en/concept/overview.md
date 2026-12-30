# Safety Incident Core Concepts & Governance

## 1. Scope & Boundaries
Safety Incident tracks near-miss, injury, environmental, property damage, and equipment failure events from rapid field reporting through emergency isolation, investigation, hierarchy-of-controls corrective actions, verification, and regulatory packet preparation. It does not replace general quality CAPA, on-call scheduling, or clinical medical records.

## 2. Severity Governance
- Levels: `minor`, `moderate`, `major`, `critical`, `emergency`.
- **Emergency Auto-Dispatch**: Reporting or upgrading to `emergency` automatically generates an urgent on-site isolation control task and sends a deduplicated alert to the safety manager.
- **Upgrade / Downgrade Rules**: Upgrading severity requires a documented factual basis; downgrading requires Safety Manager / Administrator approval with a recorded reason.

## 3. Privacy Isolation for Injured Personnel
- Personal health and identity details are stored in a dedicated table (`incident_people`) protected by an explicit ACL (`incident_people_acl`).
- Ordinary roles receive masked names (`***`) with phone numbers and medical notes omitted. Dashboards, CSV exports, and regulatory packets are strictly anonymized.

## 4. Workhour-Denominated Metrics (`—` Rule)
- TRIR and near-miss rates use recorded available workhours per 200,000 hours.
- Whenever workhours are missing for a project or scope, rates display `—` with a missing-denominator alert rather than a misleading `0`.

## 5. AI Boundaries
- **Allowed**: Draft event timelines from field notes, suggest 5-Why/barrier interview questions, highlight missing fields or workhours, summarize anonymized trends.
- **Prohibited**: Assigning legal blame, approving severity downgrades, closing incidents, or automatically submitting reports to regulatory authorities.
