---
id: errors.navigation.menu-map.en
title: Error Tracking Workspace Navigation Map
type: menu-map
feature: errors
scope: end-user
locale: en
aliases:
  - where is error tracking located
  - where do I upload sourcemaps
  - where to view quota and purge samples
  - how to export csv or print weekly report
related_tools: [getMe, getDashboard, listIssues]
related_pages: [application]
prerequisites:
  - Error Tracking is installed in the workspace application hub
negative:
  - No unauthenticated external URL is exposed
last_verified: v0.1.0
---

# Error Tracking Navigation Map

Open **Error Tracking** from the workspace Application Hub. The top bar provides four workspaces:

## 1. Issues
- Four KPI cards summarizing unresolved issues, regressions, 24h events, and stored samples versus total events.
- Filter by project, status, environment, priority, release, or search query; export formula-safe CSV or print an A4 weekly report.
- Select multiple rows to preview and merge issues, or click any issue to open the right-side detail drawer (redacted stack, SourceMap toggle, sample switcher, maintainer assignment, release resolution, snooze, group notify, and task creation).

## 2. Trends
- View hourly error bar charts decoupled from sample storage across 24h / 7d / 14d / 30d windows, release markers, and top issues by volume.

## 3. Releases
- Inspect releases ordered by monotonic `deploy_seq`, register new releases, compare two releases side by side, and manage manually uploaded offline SourceMap v3 artifacts.

## 4. Setup
- Configure projects, Origin allowlists, ingest key rotation, lightweight JSON contract examples, self-test trigger, offline JSON batch import, ignore rule templates, and quota/retention cleanup controls.
