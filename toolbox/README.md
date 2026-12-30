# Toolbox

An offline-first all-team workspace with **28 practical utilities** for engineering, product, operations, finance, and administration—plus a **Composable Pipeline Workbench**, **Smart Clipboard Auto-Detection**, **Team Popular Top Ranking**, reusable personal/team presets, and expiring snippet sharing.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Toolbox Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights

- **28 Offline-First Utilities (Zero External CDN)**
  - **Office & Productivity (5)**: CSV / Excel Table Processor (dedupe by column, transpose, pick columns, JSON/Markdown/UTF-8 BOM CSV export), Chinese RMB Uppercase & Financial Number Formatter, CN Mobile / Resident ID (GB 11643) / USCC Tax ID (GB 32100) Validator & Batch Privacy Masking, Text Cleaner & Line Batch Processor (trim/dedupe/sort/affix/regex replace/extract emails & URLs), Persistent Pomodoro Focus & Meeting Countdown Timer (with Web Audio chime).
  - **Image & Media (5)**: Image Compressor, Image Crop & Resize, Batch Image Format Converter (PNG/JPEG/WebP), **Batch Text Watermark & Seamless Long-Image Stitch**, QR Code Generator (PNG/SVG) & Local Decoder.
  - **Dev & Formatting (5)**: JSON Formatter / Minifier / Validator / TypeScript Interface Generator, YAML ↔ JSON Converter, SQL Formatter & Minifier, Line-by-Line Text Diff Viewer, **Enhanced Markdown (GFM) Live Preview with Rich-Text Copy & Standalone HTML Export** + HTML Entity Escape.
  - **Regex & Time (4)**: Real-time Regex Tester with match highlights & capture groups, 5/6-field Cron Parser with next 10 run times, Timestamp & Multi-Timezone Converter, Word / Line / Byte Counter & 10-Style Case Converter.
  - **Encoding & Security (5)**: JWT Inspector, Base64 Text & File DataURL Codec, URL Codec & Query Parameter Editor, UUID / ULID / NanoID Batch & Strong Password Generator (with entropy meter), Hash & HMAC Calculator (MD5, SHA-1/256/384/512, HMAC).
  - **Design & Network (4)**: Image Eyedropper / Dominant Palette Extractor & Color Converter (HEX/RGB/HSL/OKLCH + WCAG Contrast), BigInt Base & Storage Unit Converter, IPv4 CIDR Subnet Calculator, HTTP Status Codes & MIME/ASCII Cheatsheet.
- **Composable Pipeline Workbench**: Chain transforms (`URL Decode → Base64 Decode → JSON Format`, `YAML → JSON → Minify → Base64`, `JSON → Sort Keys → SHA-256`, `Dedupe & Sort → Privacy Masking`) with step-by-step intermediate inspection and team-shared recipe presets.
- **Smart Clipboard Detector**: One-click detection of JWT, JSON, Unix timestamps, Cron schedules, URLs, HEX colors, IPv4 CIDR, IDs/tax codes, financial amounts, Base64, and Excel/CSV tables—jump straight to the matching tool with auto-prefilled input.
- **Team Popular Ranking, Presets & Expiring Snippets**: Privacy-safe team top tools bar (counts tool IDs only, never user inputs), private/team presets, and expiring or burn-after-read snippets with embeddable read-only links (`?embed=1&theme=&lang=`).
