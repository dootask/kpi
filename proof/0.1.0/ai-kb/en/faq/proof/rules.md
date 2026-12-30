---
id: proof-rules.faq.en
title: Creative Proofing FAQ (Version Migration, Internal Isolation, Browser Support, Approval Gate)
type: faq
feature: proof
scope: end-user
locale: en
aliases:
  - Why is an annotation marked Needs Reposition
  - Can external guests see internal comments or internal counts
  - Which formats are supported
  - Why is locking blocked or stale approval rejected
related_tools: [getOpenAnnotations, getVersionDecisions]
related_pages: [application]
negative:
  - AI tools cannot issue external share links, delete assets, or lock versions
last_verified: "0.1.0"
---

# Creative Proofing FAQ & Rules

## 1. Version Carry-Over & `needs_reposition`
When carrying open annotations into a newer version, items are never auto-marked resolved. If image/PDF dimensions or page count change, or if a video is trimmed shorter than an existing annotation timestamp, the original coordinates/timestamps are preserved and flagged `needs_reposition` until confirmed.

## 2. Zero Internal Leakage on External Views & Exports
Every external share page, API, and CSV/JSON/Print export strictly filters `visibility = 'external'`. Neither internal comment bodies nor internal counts are ever included. External guest authors are explicitly marked unverified.

## 3. Browser Compatibility & Security
Only browser-native PNG, JPEG, WebP, GIF, PDF, MP4 (H.264), and WebM are accepted. HTML, SVG, and active script payloads (even disguised under image extensions) are strictly rejected. Server-side remote media fetching is disabled.

## 4. Approval Gate, Stale Decisions & Instant Revocation
- Locking requires 100% required-reviewer approval on the current version and 0 open blocking annotations.
- Late approvals targeting an older version once a newer version exists are rejected (`409 stale_version`).
- Revoking a share link immediately blocks subsequent Range media playback and annotation requests (`410 Gone`).
