# Bookmarks

A unified team bookmark directory, onboarding navigation portal, and link management hub built for collaborative workspaces.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Bookmarks Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Pinned Quick-Access Portal & `/` Instant Jump**: Combine core internal portals and frequent team links with custom short aliases (e.g., `/git`, `/mdn`, `/figma`). Press `/` from anywhere (outside text inputs) or click Quick Jump to open any link in one keystroke.
- **Curated Collections & Public Onboarding Packs**: Bundle links into themed collections (such as a New Hire Onboarding Pack), pin them to the home portal, and optionally publish no-login public share pages (`/c/:token`) with QR codes and responsive `<iframe>` embeds (`?embed=1&hideHeader=1&theme=&lang=`).
- **One-Click Browser Import & Export**: Import standard Netscape HTML bookmark files from Chrome, Edge, Firefox, or Safari—preserving nested folder hierarchies—as well as JSON and CSV, with preview, visibility mapping, and duplicate skipping. Export filtered or all visible bookmarks back to Netscape HTML, JSON, or Excel-ready UTF-8 BOM CSV.
- **Multi-Select Batch Management & Broken-Link Cleanup**: Toggle batch mode with tri-state checkboxes to bulk move folders, append tags, update visibility, pin/unpin, archive/restore, or delete; archive or clean all dead links in one click.
- **Smart Duplicate Detection & Merge**: Real-time normalized-URL duplicate warning while adding links, plus a deduplication tool that merges tags, sums visits, preserves pinned status, and removes redundant copies.
- **SSRF-Hardened Auto Metadata & Scheduled Health Checks**: Automatically extracts titles, descriptions, OG covers, and favicons safely (strict SSRF & DNS rebinding protection, redirect hop validation, Brotli/Gzip/Deflate decompression, GBK/UTF-8 decoding) and runs concurrent scheduled/manual dead-link checks.
- **Scoped Visibility & Full-Text Search**: Organize with nested folders, tags, and three visibility levels (**All Members**, **Selected Departments**, **Personal**), integrated with workspace global search.
