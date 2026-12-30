# Access Review

Periodic access certification and revocation verification workspace for system owners, department managers, resource owners, IT executors, independent verifiers, and audit observers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Access Review Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **System Registry & Immutable Permission Snapshots**: Ingest CSV permission snapshots covering employees, external collaborators, service accounts, orphan accounts, and multi-path group inheritance without storing any passwords or credentials. Automatically flag terminated employees, ownerless service accounts, and expiring external accounts without auto-deleting accounts.
- **Two-Stage Access Review Campaigns**: Freeze snapshot scope and route manager and resource-owner certification stages. Strictly enforce separation of duties (no self-review, including service accounts controlled by the reviewer) with mandatory substitute assignment before decision.
- **Individual Certification & Conflict Resolution**: Record retain, revoke, downgrade, or time-boxed exception decisions with business justification. High-risk entitlements cannot be batch-retained; stage contradictions enter a dedicated conflict queue and never generate revocation tasks until independently resolved.
- **IT Revocation & Independent Re-Verification**: Generate controlled IT execution lists with external ticket tracking, separate IT execution reporting from independent verification, require every inheritance path to be removed and confirmed by a complete snapshot before marking `verified`, and treat missing records in partial snapshots as `unknown`.
- **Permission Drift & Exception Expiry**: Detect new or escalated grants between snapshots and launch supplemental reviews without altering the original campaign denominator. Expired time-boxed exceptions automatically generate a single deduplicated supplemental review.
- **Compliance Reporting & Audit Trail**: Track review coverage rate and revocation completion rate independently, enforce close gates when revocations remain unverified, and export PII-masked compliance lists.
