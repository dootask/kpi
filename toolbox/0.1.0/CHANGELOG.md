# Changelog

## 0.1.0

- Released Toolbox with 28 offline-first utilities across Office & Ops, Image & Media, Dev & Formatting, Regex & Time, Encoding & Security, and Design & Network categories.
- Added 6 office & batch utilities: CSV/Excel table processor (dedupe/transpose/pick columns/UTF-8 BOM CSV), Chinese RMB uppercase & finance formatter, CN mobile/ID/USCC validator & batch privacy masking, text cleaner & line batch processor, batch image watermark & seamless long-image stitch, and persistent Pomodoro & meeting countdown timer with Web Audio chime.
- Upgraded Markdown preview with GFM tables/task lists, one-click rich-text clipboard copy (`text/html`), and standalone styled HTML export.
- Added Composable Pipeline Workbench with 4 built-in templates, step-by-step intermediate inspection, and recipe preset saving.
- Added Smart Clipboard Detector for one-click format detection and auto-prefilled tool launch.
- Added privacy-safe team popular tool usage ranking (`POST /api/stats/tools/:id/use`, `GET /api/stats/popular`), favorites/pinned sorting, team presets, and expiring/burn-after-read snippet sharing with iframe embed support.
