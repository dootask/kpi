# PDF Tools

A lightweight, privacy-first PDF workbench built for everyday office document processing.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="PDF Tools Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

### Local · Zero-Upload Processing (Browser)
Files never leave your device for everyday editing:
- **Preview & Page Organizer**: Render crisp page thumbnails, reorder pages via drag-and-drop or controls, rotate single/batch pages (90° / 180°), remove unwanted pages, and export a clean PDF.
- **Merge & Split**: Combine multiple PDFs in custom order, extract arbitrary page ranges (e.g. `1-3,5,8-10`), or split every page into individual PDFs.
- **Watermarks, Electronic Signatures & Auto Headers/Footers**:
  - **Text & Image Watermarks**: Real-time visual preview with diagonal tiling or 9-grid placement, full CJK/Unicode text support, custom image/stamp overlays, and one-click team or personal preset sync.
  - **Handwritten & Image Signatures**: Smooth mouse/touch signature pad (Black/Blue/Red ink, adjustable stroke, save personal signature presets) and transparent image stamps (with white-background removal), drag-to-position & corner-resize directly on the PDF preview, and apply to current page, last page, all pages, or custom page ranges.
  - **Auto Headers, Footers & Page Numbers**: 6-slot header/footer editor with `{page}` / `{total}` templates, custom starting number, cover-page skip, font size/color/margin controls, and CJK-safe canvas rasterization.
- **Text Extraction & Irreversible Redaction**:
  - **Text Extraction (TXT / Markdown)**: Structured per-page text extraction with live search highlighting, one-click copy, and `.txt` / `.md` export.
  - **True Sensitive Info Redaction**: Draw redaction boxes directly on page previews or auto-locate keywords and common patterns (phone numbers, national IDs, emails, amounts/cards); redacted pages are rasterized at high DPI with solid black fills so underlying text can never be selected or recovered.
- **PDF ↔ Image Conversion & Batch Watermark Queue**: Export PDF pages to PNG/JPEG (1x/2x/3x DPI), assemble PNG/JPEG/WebP images into PDFs, or watermark multiple PDFs in a local batch queue and download them as a single `.zip`.
- **Metadata Editor & Privacy Scrub**: Read and edit Title, Author, Subject, Keywords, Creator, and Producer, or scrub all authoring & software traces with one click before external sharing.

### Server-Enhanced Processing (Ephemeral)
Powered by a lightweight pure-Go PDF engine. Uploaded files are processed in isolated temporary storage and immediately discarded—never archived on the server:
- **AES-256 Encryption & Decryption**: Protect PDFs with user/owner passwords and granular print/copy/modify/annotate permissions, or unlock authorized PDFs.
- **Optimization & Batch Compression**: Shrink single or multiple PDFs concurrently with before/after size savings breakdown and one-click `.zip` packaging.
- **Compliance & Metadata Inspection**: Validate ISO-32000 compliance (strict & relaxed) and inspect version, encryption state, page dimensions, and structural flags.
- **Large-File Merge & Split Channel**: Optional server-side merge/extract channel for oversized documents.

### Synced Presets & Personal History
- **Watermark & Signature Presets**: Maintain shared team watermark templates, personal watermark presets, and personal signature presets.
- **Operation History**: Track your recent local and server PDF operations (metadata only—never storing original PDF contents) with single-item deletion and one-click clear.
