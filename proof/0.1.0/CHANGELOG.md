# Changelog

## 0.1.0

- Initial release of Creative Proofing (`proof`):
  - **Intake & Versioning**: Batch drag-and-drop uploads for browser-native images (PNG/JPEG/WebP/GIF), PDF, and MP4/WebM video with chunked resumable sessions, SHA-256 verification, strict rejection of HTML/SVG active content, and naming-based version attachment suggestions without overwriting prior versions.
  - **Spatial & Timecode Annotations**: Point, rectangle, arrow, and freehand vector overlays; PDF page annotations normalized to upright CropBox coordinates with rotation preservation; video timestamp and range annotations with keyboard navigation (`[`/`]`), threaded replies, internal-only visibility, assignee filters, and host task creation.
  - **Version Comparison & Carry-Over**: Side-by-side linked zoom comparison, image opacity overlay diff, linked video playback comparison, and selective carry-over of unresolved annotations with automatic `needs_reposition` flagging whenever dimensions, page count, or video duration change.
  - **Review Rounds & Governance**: Internal-to-external multi-stage rounds, required/optional reviewers, audited approve/request-changes/revoke decisions, stale-version decision protection, approval locking gate, project watermark overlay, download policy, revocable external share links with `?embed=1` support, zero internal-annotation leakage, A4 print checklist, and ZIP bundle export.
