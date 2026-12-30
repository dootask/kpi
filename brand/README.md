# Brand Asset Library (DAM)

A focused Digital Asset Management workspace for brand administrators, designers, legal copyright reviewers, marketers, and authorized external partners.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Brand Asset Library (DAM) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Structured Asset Cataloging & Deduplication**: Organize logos, product photos, posters, vector masters, source files, and fonts by brand, series, campaign, and tags, with same-domain SHA-256 digest deduplication warnings and external item reference linking.
- **Immutable Versions & VI Guidelines**: Manage version lifecycles (`draft -> reviewing -> approved -> active -> superseded / withdrawn`) with independent author/reviewer separation, VI color palettes, safe-zone rules, misuse examples, and immutable historical download trails.
- **Copyright & Font Seat Governance**: Track license files, holders, validity windows, territory/media scopes, redistribution/embedding rights, and named internal font seats. Unknown or expired licenses are blocked from external sharing, and font files cannot be anonymously redistributed.
- **Local Safe Rendition Presets**: Generate exact pixel-dimension PNG/JPEG renditions (`crop` with focal point or `contain` with background fill) locally under strict pixel and memory budgets, deduplicated by parameter digest. Unsafe SVGs (scripts, external links, event attributes) are rejected; PSD/AI masters remain original + independent preview only.
- **Controlled External Brand Portals**: Package curated collections with fixed asset versions and rendition presets, optional password, expiry, and transactional download quota limits. Every download re-verifies copyright, withdrawal, and expiry state in real time.
- **Governance & Audit Trail**: Expiry and missing-license alert dashboards, CSV import preview & commit, manifest/compliance ZIP exports, and append-only audit logs.
