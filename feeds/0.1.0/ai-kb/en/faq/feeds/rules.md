---
id: feeds-rules.faq
title: Team Feeds FAQ — Deduplication, 304 Caching, Recovery & Security
type: faq
feature: feeds
scope: end-user
locale: en
aliases:
  - Do duplicate stories from two feeds push twice
  - Will recovering a paused feed flood group chat with old articles
  - Why did HTTP 304 not increase unread count
  - Why cannot private sources be shared publicly
related_tools: [getSourceHealth, listUnread, previewRule]
related_pages: [application]
last_verified: "0.1.0"
---

# Frequently Asked Questions

## Q1: If two sources publish the same story, will the group get alerted twice?
No. Entries sharing a canonical URL (stripped of `utm_*`, `fbclid`, etc.) or matching title fingerprint within the same channel are grouped into a single cluster. Instant group push rules deduplicate by cluster so the group receives only one alert, while readers can switch between every source attribution in the reader pane.

## Q2: Will same-source deduplication drop unrelated posts with similar titles?
No. Same-source deduplication checks `GUID` first, then canonical URL, then content hash. If an existing `GUID` is revised upstream, Team Feeds updates the entry and displays a revision diff banner comparing previous and updated text.

## Q3: Does an HTTP 304 Not Modified response add unread entries?
No. Conditional `ETag` and `Last-Modified` headers are sent on every fetch. A `304` response skips parsing, records zero new entries, and leaves unread counts untouched.

## Q4: When a failed/paused feed recovers, will historical backlog flood group pushes?
No. Consecutive failures honor `Retry-After` and apply jittered exponential backoff (amber) before pausing at 5 failures (red). When retested and recovered, backlogged entries from the outage are ingested silently as historical recovery items and do not trigger instant push floods.

## Q5: Why are private sources blocked from public shares and internal URLs rejected?
- **Privacy**: Public curated shares query only `scope = 'public_team'` and `approved_for_public = 1`, outputting only the human-approved title, source name, publish date, and original URL.
- **SSRF Defense**: Every URL is validated at save time, DNS resolution time, and on every HTTP redirect hop to block loopback, private RFC1918, link-local metadata, and credentialed URLs. HTML is sanitized to strip scripts, iframes, and tracking images.
