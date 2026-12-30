# Permit to Work

High-risk field operation permit management workspace for site teams, safety officers, guardians, and project leads.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Permit to Work Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Six High-Risk Permit Templates**: Hot work, working at height, confined space, temporary electrical, lifting, and excavation with preconfigured hazards, controls, required sign-off roles, and max duration limits.
- **Area-Time Conflict Detection**: Automatically detects overlapping permits in the same area and exclusive work group; requires explicit authorized waiver to override.
- **LOTO Isolation Register**: Numbered energy isolation points with lock-tag tracking, photo proof, conservation accounting (`planned = pending + verified + failed + removed`), and mandatory removal or residual risk sign-off before closure.
- **Gas Testing & Validity Guards**: Tracks O₂ %, LEL %, H₂S ppm, and CO ppm with automatic threshold evaluation and validity window enforcement (`valid_until >= planned_start_at`).
- **Multi-Role Sign-Off & Full Lifecycle**: `draft → submitted → risk_review → awaiting_signoff → issued → active → suspended → closed / expired / revoked`. Blocks issuance if any required role (including safety officer) or control item is incomplete.
- **Suspension Reconfirmation & Versioned Changes**: Suspensions exceeding the threshold (default 2 hours) require safety reconfirmation before resuming; extensions (capped by max valid duration) and personnel replacements automatically spawn read-only historical versions.
- **QR Verification, A4 Audit Print & Offline Draft Queue**: On-site QR verification with role-based data masking, A4 print layout with page-break protection, CSV BOM import/export, and offline safe-draft synchronization.
