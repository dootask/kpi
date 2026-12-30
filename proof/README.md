# Creative Proofing

A structured creative proofing workspace for design, marketing, and video teams — replacing scattered screenshots and chat threads with versioned review rounds, precise spatial/timecode annotations, and governed external sharing.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Creative Proofing Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights

- **Resumable Intake & Safe Versioning**: Drag and drop PNG, JPEG, WebP, GIF, PDF, and browser-playable MP4/WebM assets with chunked resumable upload, SHA-256 integrity checks, strict HTML/SVG rejection, and naming-based version suggestions that attach as new versions without overwriting history.
- **Spatial & Timecode Annotations**: Place point, box, arrow, or freehand annotations on images, rotated PDFs (CropBox-normalized coordinates), and video timestamps or ranges. Filter by unresolved status or assignee, mark internal-only notes, navigate with keyboard shortcuts, and convert items into workspace tasks without leaking internal remarks.
- **Visual Version Comparison**: Compare any two versions side-by-side with linked zoom, overlay images with adjustable opacity, or compare videos with linked timeline scrubbing. Carry unresolved annotations into newer versions with automatic repositioning alerts when dimensions or duration change.
- **Internal-to-External Review Rounds**: Configure required and optional reviewers across internal and external stages. Every approval, change request, and revocation is audit-logged; stale decisions on older versions never count toward newer versions; locking requires all required approvals with zero blocking issues.
- **Governed External Sharing & Export**: Control project watermarks, download permissions, single-use or expiring share links, and `?embed=1` iframe embedding. Revoking a link immediately blocks subsequent media Range and annotation requests. External views and exports never expose internal annotations or internal counts. Print A4 proofing checklists or export original assets with comment reports.

## Scope & Defaults

- Accepts browser-native images, PDF, and MP4/WebM videos only (no server-side transcoding or remote media fetching).
- Visual watermarks deter casual sharing and do not prevent screen capture of displayed content.
