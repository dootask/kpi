# Team Feeds

Team Feeds is a collaborative industry intelligence and RSS/Atom/JSON Feed radar built for workspaces and teams. It replaces ad-hoc website polling with structured public feed subscriptions, isolated personal reading, shared team triage, keyword rules, curated digests, and compliant link sharing.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Team Feeds Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights

- **Standard Feed Ingestion & OPML**: Subscribe to public RSS 2.0, Atom 1.0, and JSON Feed 1.0/1.1 sources with live preflight checks, conditional HTTP caching (`ETag` / `Last-Modified` / `304 Not Modified`), `Retry-After` handling, jittered exponential backoff, and OPML 2.0 group import/export.
- **Strict Outbound & Content Security**: Built-in SSRF validator inspects URL schemes, userinfo credentials, every DNS resolution, and every redirect hop to block loopback, private networks, and link-local endpoints. HTML content is sanitized to strip scripts, tracking pixels, and auto-loaded third-party resources.
- **Cross-Source Clustering & Revision Diff**: Automatically clusters duplicate stories across multiple feeds so groups receive only one alert while readers can switch between every source attribution. Detects article revisions and highlights headline/summary changes.
- **Personal Reading vs Team Triage**: Personal unread, star, personal notes, and date-based batch mark-read are completely isolated per member. Shared team triage tracks `Pending`, `Claimed`, `Followed`, and `Ignored` items, supports member assignment, task escalation, and CSV export.
- **Rules, Digests & Public Curated Sharing**: Combine keywords, exact phrases, exclusions, languages, and source filters with historical dry-run previews. Generate editable digests for group delivery or print, and publish curated link-only feeds (strictly excluding private sources and full-text reprints) with QR codes and `iframe` embeds.
