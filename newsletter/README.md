# Newsletter

A compliant newsletter & email subscription workspace built for marketing editors, list administrators, campaign reviewers, and operations teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Newsletter Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Consent & Double Opt-In**: Public subscription form with privacy policy versioning, consent generation tracking, and double opt-in confirmation (`GET` preview-only against mail scanners, `POST` explicit activation).
- **Quarantined List Imports**: CSV preview and commit with source & proof verification; unverified records enter quarantine and cannot be emailed. Email normalization lowercases only the domain and preserves the local-part as-is.
- **Workspace-Level Suppression**: Global unsubscribe, hard bounce, and complaint suppression entries override all list memberships and preferences. Supports both web one-click unsubscribe and RFC 8058 one-click `POST` without login or cookies.
- **Versioned Segments & Dual-Format Editor**: Safe JSON segment rules with eligible/excluded breakdown, HTML + plain text dual-format campaign versions, whitelisted variable rendering with fallbacks (e.g., `{{name|Friend}}`), HTML sanitization, and independent review (author cannot self-approve).
- **Frozen Queue & Honest Delivery States**: Schedule freezes content version and eligible snapshot, re-verifying consent/suppression immediately before SMTP submission. Distinguishes `queued`, `submitted_to_relay`, `delivered`, `failed`, `uncertain` (post-DATA timeout—never blindly resent on restart), `suppressed`, and `cancelled`.
- **Zero-SMTP Out-of-the-Box Experience**: Works completely without an external SMTP server via preview, EML export (never counted as real relay submissions), and a built-in Local Simulated Inbox. Standard TLS/STARTTLS SMTP relays are supported when configured, with write-only credentials.
