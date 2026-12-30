# Feature Flags

**Feature Flags** is a multi-environment progressive delivery and runtime configuration workbench designed for engineering and release teams. Replace scattered config files and risky redeployments with deterministic bucketing, strict environment isolation, dual-person production reviews, and instant emergency kill switches.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Feature Flags Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Environment Isolation**: Strict separation across `dev`, `staging`, and `prod` environments with persistent header indicators and clear visual warnings on production operations. Copy rules across environments without ever leaking SDK credentials.
- **Deterministic Rule Engine**: Strict evaluation order (`Kill Switch > Prerequisites > Explicit Exclude > Ordered Rules > Default Value`) backed by SHA-256 10,000-bucket hashing (`env:flag:subject`). Expanding rollout percentages from 5% to 20% preserves 100% of previously matched subjects; anonymous requests without `subjectKey` never hit percentage rules randomly.
- **Safety Guardrails**: Automatic prerequisite cycle detection, non-overlapping progressive rollout schedules (e.g., 5% -> 20% -> 50% -> 100%), production diff & sample impact previews, and mandatory second-person review (authors cannot self-approve in production).
- **Emergency Kill Switch & Rollback**: One-click immediate shutdown cancels all pending rollout steps and increments the revision so stale background workers can never override an emergency stop. Roll back to any historical snapshot cleanly via a new incrementing revision.
- **Lightweight SDK Snapshots & Health**: Read-only environment access tokens (hashed at rest, shown once on creation) pull immutable versioned snapshots with full `ETag` / `304 Not Modified` support, 30-second recommended polling, and 5-minute offline hard-expiry fallback to safe defaults. Track pull freshness, anonymous hit distribution, unused flags, and overdue cleanups with one-click task handoff.
- **Import, Export & Templates**: Reusable flag templates, CSV inventory export/import, and sanitized JSON portability (credentials automatically stripped).
