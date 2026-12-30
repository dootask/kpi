# Shortlinks

Create custom short links and dynamic live QR codes with smart device/A-B routing, automatic backup QR failover, CSV batch generation, ZIP QR packaging, destination health monitoring, risk alerts, bot-filtered scan analytics, and promotional poster export.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Shortlinks Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Custom Short Links & Smart Routing**: Auto-generate or customize short codes (`/apps/shortlinks/r/:code`) with protocol and SSRF safety checks (`http://`/`https://` only). Configure direct 302 redirects, **device-based routing** (iOS / Android / Desktop + fallback URL), or **weighted A/B split testing** with real-time per-variant performance comparisons.
- **Dynamic Live QR Codes with Cap Failover**: Print once, update anytime. Manage multi-card customer service or event QR pools in manual or automatic round-robin mode, set per-card scan limits (`maxScans`) with real-time progress bars, and let the backend seamlessly switch to the next available backup card when full (or show a friendly fallback card when all cards reach capacity).
- **CSV Batch Import & Bulk QR ZIP Export**: Download the standard CSV template, upload or paste rows (`title,code,target_url,group_name,tags,utm_source,utm_medium,utm_campaign`) with pre-flight preview and per-row error reporting; multi-select links in the workspace to export all styled high-res QR PNGs together with `manifest.csv` in a single `.zip` archive.
- **Liveness Monitoring & Risk Alert Banner**: Run single-link, bulk, or periodic destination URL health checks (`unknown` / `ok` / `broken`). An auto-hiding risk alert banner highlights broken destinations, links expiring within 7 days, links at ≥85% click quota, and live QR pools with ≤1 available backup card—click any chip to filter immediately.
- **Bot-Filtered Analytics, UTM Builder & Poster/Embed Sharing**: Track daily trends, 24-hour heatmaps, devices, OS, browsers, referers, UTM tags, and A/B variants with an **Exclude Bot Traffic** toggle and CSV export; customize QR styles and export SVG, PNG, or ready-to-share vertical promotional poster PNGs; embed public landing cards transparently via `?embed=1` with automatic height sync.
