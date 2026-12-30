---
id: feeds-entry.menu-map
title: Team Feeds Navigation & Entry Map
type: menu-map
feature: feeds
scope: end-user
locale: en
aliases:
  - Where to open Team Feeds
  - Team Feeds tabs and drawers
related_tools: [getDashboard, listUnread, getSourceHealth, previewRule, draftDigest]
related_pages: [application]
last_verified: "0.1.0"
---

# Team Feeds Navigation Map

- **Main Entry**: App Center -> Team Feeds (`/apps/feeds/`)
- **Primary Tabs**:
  1. **Reader**: 3-pane desktop reader (source tree, entry list, sanitized prose) with mobile drill-down navigation, multi-source cluster switching, revision diffs, personal stars/notes, date-based batch mark-read, and non-input shortcuts (`J/K/M/S//`).
  2. **Team Triage**: Shared queue (`Pending`, `Claimed`, `Followed`, `Ignored`) with member assignment, workspace task creation, public curation approval, and CSV export.
  3. **Sources**: Channel management and public-only cloning, source health dashboard (`Active`, `Backoff`, `Paused`), live URL preflight, single-source retest, batch actions, OPML import/export, and public curated QR/embed management.
  4. **Rules & Digests**: Keyword/phrase/exclude rules with historical dry-run, editable digest drafts with print & group broadcast, channel analytics/backlog leaderboard, and retention cleanup.
- **Public / Embedded View**:
  - Curated Link Feed: `/apps/feeds/public/{token}` (supports `?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`)
