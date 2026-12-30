# Site Log

Auditable daily construction site log workspace for project managers, site engineers, supervision engineers, and labor crews.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Site Log Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Project & Zone Structure**: Organize sites by project, bid section, building/floor area, timezone, and weather source. One primary daily log per project per local date with collaborative draft merging.
- **Workforce, Equipment & Materials**: Log crew headcount and regular/overtime hours, machinery runtime/idle hours, and material deliveries with deterministic base-unit conversion (e.g., `t -> kg`, `m³ -> L`). Negative durations or quantities are strictly rejected.
- **Verified Progress & Supervision**: Every progress entry binds a concrete quantity, measurement unit, building/floor area, and verification source reference. Record supervision side-station checks, witness sampling, concealed acceptance, and verbal directives.
- **Authorized Severe Weather Stoppage**: Hazardous weather stoppages (heavy rain, storm, typhoon) require authorized project manager or designated weather-stop roles.
- **Obstacle Escalation & Task Escalation**: Track site obstacles with severity, owner, due date, and escalation policy, with one-click escalation into workspace tasks.
- **Deduplicated Photo Evidence**: Upload site photos with capture timestamp, GPS accuracy, device sequence deduplication, and SHA-256 digest check to prevent duplicate photo reuse. Downloads enforce secondary authentication and project scope verification.
- **Audit Lifecycle & Post-Lock Amendments**: Strict workflow `draft -> submitted -> reviewed -> locked` (or `returned` for revision). Locked logs generate a deterministic snapshot hash and reject direct field overwrites; subsequent corrections are appended as formal amendments displaying both amendment date and original log date.
- **Weekly Reports, Offline Queue & CSV**: Weekly summary with explicit denominator disclosure (recorded days vs calendar days, open obstacles, photo coverage gaps), weak-network offline queue synchronization (high-risk signoff/lock strictly online), and UTF-8 BOM CSV import/export with optional desensitization.
