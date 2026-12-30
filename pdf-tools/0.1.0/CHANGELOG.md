# Changelog

## 0.1.0

- Initial release of **PDF Tools**.
- Local zero-upload PDF engine:
  - Page preview, drag-and-drop reorder, rotate, delete, merge, and split.
  - CJK-safe text/image watermarking with live preview and team/personal preset sync.
  - Handwritten/image electronic signatures with interactive drag-to-place & resize and personal signature presets.
  - Auto headers, footers, and page numbering with `{page}` / `{total}` templates and cover-page skip.
  - Structured PDF text extraction with live search highlight and TXT / Markdown export.
  - Irreversible true PDF redaction with manual box drawing, keyword/pattern auto-location, and high-DPI rasterized black fills.
  - PDF ↔ image conversion, local metadata editor & one-click privacy scrub, and multi-file batch watermark queue with `.zip` packaging.
- Lightweight pure-Go server-side PDF engine for AES-256 encryption, decryption, single & concurrent batch optimization (with `.zip` packaging), compliance & metadata inspection, and large-file merge/split.
- SQLite WAL persistence for team/personal watermark presets, personal signature presets, and metadata-only personal operation history.
