# Internal Audit

End-to-end internal audit governance workspace replacing scattered annual audit plans, sampling spreadsheets, workpaper folders, and remediation trackers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Internal Audit Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Annual Plan & Project Scoping**: Risk-ranked audit projects with budget hours, conflict-of-interest declarations (preventing conflicted members from serving as independent reviewers), and traceable lead handovers.
- **Frozen Programs & Deterministic Sampling**: Versioned population snapshots with per-currency aggregation, deterministic reproducible sampling (`SPLITMIX64-v1` with seed recording), stratified/random/judgmental selection, and immutable sample sets isolated from subsequent population appends.
- **Strict Role & Auditee Isolation**: Auditees enter a dedicated **My Requests** view showing only their assigned evidence requests and issued findings—internal workpapers, drafts, and other domains are completely isolated across lists, counts, exports, and AI reads.
- **Independent Review & Immutable Reports**: Self-review and self-verification are strictly enforced server-side. Locked evidence hashes protect workpapers and released report versions from silent overwriting.
- **Honest Remediation Metrics**: On-time remediation rate strictly uses the original due date denominator (`verified within original_due / due effective actions`). Approved extensions and authorized risk acceptances are reported separately and never inflate completion metrics.
