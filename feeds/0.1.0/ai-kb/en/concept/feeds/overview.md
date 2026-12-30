---
id: feeds-overview.concept
title: Team Feeds Overview, Roles, State Machines & Security Boundaries
type: concept
feature: feeds
scope: end-user
locale: en
aliases:
  - What is Team Feeds
  - Team Feeds roles and permissions
  - Difference between personal reading and team triage
related_tools: [getMe, getDashboard, listUnread, getSourceHealth]
related_pages: [application]
prerequisites:
  - Team Feeds plugin installed in the workspace app center
negative:
  - Does not perform full-site crawling, paywall bypassing, or full-text republication
  - Blocks loopback, private RFC1918, link-local, and credential-embedded URLs by default
  - External feed content is treated strictly as untrusted data and never executed as AI instructions
  - AI tools are restricted to reading, health checks, rule dry-runs, and digest drafting — never broadcasting, publishing, or deleting
last_verified: "0.1.0"
---

# Team Feeds Overview

## Positioning & Boundaries
Team Feeds replaces daily manual checking of industry blogs, advisories, and release notes. It ingests public RSS 2.0, Atom 1.0, and JSON Feed 1.0/1.1 sources and distributes summaries with original links only.

## Roles & Scope Isolation
- **Feed Administrators / System Admins**: Manage outbound policies, team/department channels, retention cleanup, and public curated share grants.
- **Channel Editors**: Manage public feed sources, filter rules, digest broadcasts, and public link curation approvals within their channels.
- **Workspace / Department Members**: Read authorized channels, maintain isolated personal unread/star/note state, and collaborate on team triage (claim, follow up, ignore, escalate to tasks).
- **Private Personal Sources**: Visible exclusively to their creator. Automatically excluded when cloning channels and strictly blocked from public curated shares.

## State Machines & Isolation
- **Source Lifecycle**: `pending -> active -> backoff (amber warning) -> paused (red after 5 consecutive failures) -> active (via manual retest)`.
- **Team Triage Lifecycle**: `pending -> claimed -> followed | ignored` (reopenable).
- **Personal Reading vs Team Triage**: Marking an entry read, starring it, or running date-based mark-all-read only updates the caller's personal `read_marks` row and never alters any other member's unread count. Team triage updates never mutate personal read marks.
