# Changelog

## 0.1.0

- Initial release of Shortlinks: custom short links & 302 redirects, dynamic live QR landing cards (manual & round-robin), target change history, passcode/schedule/click-limit access controls, scan/click analytics with CSV export, built-in UTM builder, customizable QR code SVG/PNG export, and transparent `?embed=1` embedding.
- Smart routing engine: added device-based routing (iOS / Android / Desktop + fallback URL), weighted A/B split testing with per-variant click analytics, and per-card scan caps on dynamic live QR codes with automatic failover to backup cards and real-time capacity progress bars.
- Batch operations: added CSV batch short-link creation with template download, live pre-flight validation, and detailed error reporting, plus multi-select batch QR code ZIP export (high-res styled PNGs + `manifest.csv`).
- Health monitoring & risk alerts: added on-demand and periodic destination URL liveness checks (`unknown` / `ok` / `broken`) and an auto-hiding top risk alert bar surfacing broken URLs, links expiring within 7 days, quota usage ≥85%, and live QR pools with ≤1 backup card left.
- Bot traffic filter & promotional poster export: added automatic crawler/preview bot UA detection with an "Exclude Bot Traffic" toggle in analytics and CSV exports, plus one-click promotional poster card PNG generation in the Share & QR modal.
