---
id: feeds-workflow.howto
title: OPML Migration, Rule Dry-Run, Digests & Public Curation Guide
type: howto
feature: feeds
scope: end-user
locale: en
aliases:
  - How to import OPML feeds
  - How to preview filter rules and draft digests
  - How to share curated public feed links and embeds
related_tools: [listUnread, getSourceHealth, previewRule, draftDigest]
related_pages: [application]
last_verified: "0.1.0"
---

# Core Workflows

## 1. Adding Feeds & OPML Import/Export
1. Open the **Sources** tab and click **Add Feed**. Enter a public HTTP(S) feed URL and run **Preflight & Preview** to verify SSRF compliance and preview recent items before saving.
2. For bulk migration, click **Import OPML**, upload or paste an OPML 1.0/2.0 document, and click **Preview** to inspect new, duplicate, and SSRF-blocked entries before confirming.
3. Use **Export OPML** to download your subscriptions grouped by channel in standard OPML 2.0 format.

## 2. Team Triage & Task Handoff
1. Click **Triage** on any entry from the **Reader** or **Team Triage** tab to open the right-hand drawer.
2. Assign an owner, adjust priority, and record team notes. Click **Create Task** to open the workspace task creator pre-filled with the original title, authorized summary, and source URL; the task link is recorded only when a real task ID is returned.
3. Channel editors may approve public-source entries for **Public Curated Sharing** with an approved title (strictly disabled for private sources).

## 3. Rule Dry-Runs & Digests
1. In **Rules & Digests**, create a rule combining keywords, exact phrases, exclusions, and language filters.
2. Click **Historical Dry-Run** (`previewRule`) before saving to measure hit rate and catch potential false positives.
3. Click **Draft Digest** (`draftDigest`) to generate a deduplicated editable markdown summary, print it, or send it to the target group after confirmation.

## 4. Public Curated QR & Embed
Open **Public QR** on any non-personal channel to switch between **Link & QR Code** and **Embed Website** (`?embed=1&theme=light|dark&lang=zh|en&hideHeader=1` with `color-scheme` sync and `dootask:feeds:resize`).
