---
id: proof-overview.concept.en
title: What is Creative Proofing (proof)
type: concept
feature: proof
scope: end-user
locale: en
aliases:
  - What does Creative Proofing do
  - How does proof work for images PDF and video
related_tools: [getMe, getDashboard, listReviewRounds]
related_pages: [application]
prerequisites:
  - The proof app is installed in the workspace
negative:
  - Does not provide server-side video transcoding, video editing, or freeform whiteboards
  - Visual watermarks do not prevent screen capture of displayed media
last_verified: "0.1.0"
---

# What is Creative Proofing (`proof`)

Creative Proofing (`proof`) is a versioned creative review workspace for images, PDFs, and browser-playable videos that replaces scattered screenshots and chat threads.

## Roles & Access Scope
- **Administrator**: Manages all projects, round templates, workspace quotas, and orphan file cleanup.
- **Project Lead**: Configures project watermarks, download policy, department access, review rounds, locking, and external share links.
- **Designer**: Uploads versioned assets with chunked resume and naming-based version suggestions, and resolves assigned annotations.
- **Internal Reviewer**: Adds internal or external annotations, marks blockers, and records approve / request-changes / revoke decisions.
- **External Guest**: Views and comments only on external-visible items of the authorized round; original downloads are disabled by default.

## Lifecycle
`uploading -> ready -> in_review -> changes_requested / approved -> locked -> archived`.
Locking requires every required reviewer to approve the current version with zero unresolved blocking annotations.
