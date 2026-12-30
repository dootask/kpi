---
id: errors.workflow.howto.en
title: Ingest Events, Upload Offline SourceMaps, and Resolve Issues
type: howto
feature: errors
scope: end-user
locale: en
aliases:
  - how to send error events
  - how to upload offline sourcemaps
  - how to mark an issue fixed in a release
  - how to import offline json error samples
related_tools: [getDashboard, listIssues, compareReleases]
related_pages: [application]
prerequisites:
  - Developer or maintainer role in the target project
negative:
  - Auditor role is read-only and cannot mutate issues or rotate ingest keys
  - Anonymous public pages and anonymous QR codes are intentionally disabled
last_verified: v0.1.0
---

# Ingestion and Triage Workflow

## 1. Connect the Lightweight JSON Ingest Contract
1. Open the **Setup** tab, select or create a project, and note the endpoint `POST /apps/errors/ingest/v1/events`.
2. Rotate or copy the one-time project ingest key (only its SHA-256 hash is stored server-side) and configure optional Origin allowlists and daily quotas (default 50,000/day, 64 KB max per event).
3. Click **Send Self-Test** to verify ingestion and automatic redaction immediately, or use **Import JSON Batch** for offline sample ingestion.

## 2. Upload Offline SourceMaps
1. Open the **Releases** tab and register a release to allocate the next monotonic `deploy_seq`.
2. Click **Upload SourceMap**, select the release, enter the minified filename matching stack frames (for example `assets/checkout.min.js`), and upload a local `.map` file.
3. Open an issue detail drawer to toggle between offline-resolved original source lines and minified frames.

## 3. Triage and Team Collaboration
- Assign maintainers from the organization directory, change priority, snooze temporarily, or mark resolved in a specific release.
- Send sanitized group notifications (category and count only, never raw stack traces) or create a follow-up task with an escaped minimal redacted stack snippet.
