# Safety Incident

A dedicated field safety incident management workspace built for safety managers, site engineers, investigation teams, and authorized medical/HR roles.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Safety Incident Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Rapid Mobile Reporting & Emergency Isolation**: Report near-miss, injury, environmental, or property damage events in seconds with location, time, people count, and photo evidence. Emergency-level reports immediately trigger an on-site isolation task and deduplicated notifications.
- **Strict Privacy Isolation for Injured Personnel**: Personal health and identity details are stored in a dedicated `incident_people` table protected by an explicit authorization table (`incident_people_acl`). Standard roles see anonymized summaries only; dashboards and exports never expose sensitive personal data.
- **Controlled Severity Triage**: Upgrading incident severity requires documented factual basis; downgrading severity requires explicit safety manager approval.
- **Structured Investigation & Root-Cause Analysis**: Build verified event timelines, 5-Why chains, and barrier assessments distinguishing direct causes, root causes, and system factors—guarding against citing "non-compliance" as the sole conclusion.
- **Hierarchy of Controls & Verification Auto-Reopen**: Categorize corrective actions into Engineering, Administrative, Training, and PPE with verification criteria and due dates. Failed verification (`fail`) automatically reopens the action and incident.
- **Independent Closure & Append-Only Amendments**: Incident closure requires all corrective actions to be verified/waived and must be reviewed by someone other than the original reporter. Once closed, original facts remain immutable; supplemental updates are recorded as append-only versions.
- **Workhour-Denominated HSE Metrics & Regulatory Packets**: Compute TRIR, near-miss rate, on-time corrective action rate, and repeat incident links using recorded workhours. When workhours are missing, rate metrics explicitly display `—` with missing-denominator alerts rather than misleading zeros.
