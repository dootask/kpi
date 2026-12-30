---
id: proof-workflow.howto.en
title: Creative Proofing Core Workflow (Upload, Annotate, Compare, Lock)
type: howto
feature: proof
scope: end-user
locale: en
aliases:
  - How to upload a new version and carry over annotations
  - How to compare versions side by side or with opacity overlay
  - How to run internal and external review rounds
related_tools: [listReviewRounds, getOpenAnnotations, getVersionDecisions, draftReviewRound]
related_pages: [application]
prerequisites:
  - Member has access to the target proofing project
last_verified: "0.1.0"
---

# Creative Proofing Core Workflow

1. **Resumable Intake & Version Attachment**: Drag PNG/JPEG/WebP/GIF, PDF, or browser-playable MP4/WebM files into the Upload drawer. Uploads use chunked sessions with SHA-256 verification. Matching filenames suggest attaching as the next version (`v2`, `v3`) for explicit confirmation without overwriting prior versions.
2. **Spatial & Timecode Annotations**: Drop pins, boxes, arrows, or freehand strokes. PDF coordinates are normalized to upright CropBox space across 0°/90°/180°/270° page rotations. Videos support timestamps and in/out ranges with `[` / `]` keyboard navigation.
3. **Version Comparison**: Switch between Single View, Side-by-Side linked zoom/playback, and Image Opacity Overlay.
4. **Review Rounds & Locking**: Apply templates (`Internal -> External`), assign required/optional reviewers, submit audited decisions, and lock once all required approvals succeed with zero open blockers.
