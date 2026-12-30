# Risk Control

Continuous enterprise risk control workspace built for risk administrators, business risk owners, control executors, independent reviewers, and governance committees.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Risk Control Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Risk Registry & Deduplication Merge**: Record business objective, risk event, cause, and consequence; activate with owner validation; merge duplicate risks with cycle rejection and alias preservation.
- **Versioned 5×5 Assessment Matrix**: Separate inherent and residual likelihood/impact scoring (`1–4` Low, `5–9` Medium, `10–16` High, `17–25` Critical), multi-dimensional impact max aggregation, mandatory control effectiveness justification for residual assessments, and strict self-assessment/self-review separation. Matrix version changes never overwrite historical approved ratings and flag methodology shifts across periods.
- **Control Catalog & Single-Denominator Execution Cycles**: Map one shared control to multiple risks while generating a single periodic execution run so completion metrics never double-count; distinguish missing evidence from failed independent tests.
- **KRI Threshold Monitoring & Hysteresis Alerts**: Record manual or CSV-imported observations with source-key idempotency, unit, and quality tags; open a single active alert episode on consecutive breaches, isolate missing/unknown values without false recovery, and close only when crossing the recovery threshold.
- **Responses & Time-Boxed Risk Acceptance**: Track avoid/reduce/transfer/accept responses with independent verification; authorize high-risk acceptance with rationale and expiry date without lowering heatmap scores; automatically expire past-due acceptances and queue a single non-duplicated review task.
- **Inherent / Residual Dual Heatmaps & Domain Isolation**: Drill into any 5×5 cell to inspect contributing risks, track acceptance badges separately, and enforce strict business-domain isolation across listings, counts, heatmaps, exports, and AI queries.
