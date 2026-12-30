# Changelog

## 0.1.0

- Initial release of Bookmarks with hierarchical folders, tags, pinned quick-access portal, click analytics, and three-tier visibility controls (all members, specific departments, personal).
- Added SSRF-hardened URL metadata fetcher (redirect validation, DNS rebinding protection, Brotli/Gzip/Deflate decompression, multi-charset decoding) and concurrent dead-link health checker with alert banner and one-click broken cleanup.
- Added one-click browser bookmark import/export (Netscape HTML preserving nested folder trees, JSON, and UTF-8 BOM CSV) with live preview and duplicate skipping.
- Added multi-select batch operations (move folder, append tags, update visibility, pin/unpin, archive/restore, delete) with tri-state brand-green checkboxes.
- Added `/` quick-jump command palette with short aliases (`shortcut`), curated Collections / Onboarding Packs with no-login public share pages (`/c/:token`), QR code, and `<iframe>` auto-resize embed.
- Added real-time normalized-URL duplicate detection and one-click duplicate merge.
- Added full-text search, workspace unified search endpoint, OpenAPI specification, and end-user AI knowledge base.
