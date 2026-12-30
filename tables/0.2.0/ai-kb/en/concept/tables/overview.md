---
id: tables-overview.concept
title: What is DooTask Tables
type: concept
feature: tables
scope: end-user
locale: en
aliases:
  - What does the Tables plugin do
  - What fields and views does DooTask Tables support
  - DooTask Tables AI and sharing capabilities
related_tools: [list-workbooks, list-templates, get-table, query-table]
related_pages: [application]
prerequisites:
  - The tables plugin is installed from the DooTask App Store
negative:
  - Cross-workbook Lookup/Rollup references and external SQL database syncing are not yet supported
last_verified: "0.2.0"
---

# What is DooTask Tables

## Overview
DooTask Tables (`tables`) is a native, lightweight collaborative multidimensional spreadsheet plugin powered by a MoonBit 1.0 Native single-binary backend (SQLite WAL) and an isomorphic Wasm-GC/Native formula engine. Teams organize procurement logs, inventory, editorial calendars, feature roadmaps, and event budgets in a clean **Workbook → Table → Fields & Records** hierarchy.

## Core Capabilities (v0.2.0)
- **11 Field Types**: `text`, `number` (number/currency/percent), `select`, `multi_select`, `date`, `checkbox`, `member`, `url`, DooTask linked `task`, live `formula`, and `image` (integrated with DooTask native image picker and full-screen lightbox preview).
- **50 Isomorphic Formula Functions & Conditional Formatting**: Frontend and backend share the exact same MoonBit formula engine across math, logic, text, and date functions. Chained formula columns recalculate in topological order, and boolean formula **Conditional Formatting rules (`format_rules`)** highlight rows or specific cells in real time.
- **Multi-View Manager & Fast Spreadsheet Editing**: Save multiple custom Grid and Kanban views per table with independent filters, sorts, grouping, and per-view hidden columns (`hidden_field_ids`). Supports multi-row/multi-column `Ctrl+V` paste from Excel or Feishu and full keyboard navigation.
- **AI-Native Bidirectional Integration**: `POST /api/tables/{id}/query` provides server-side filtering, sorting, pagination, grouping, and aggregations (`sum`/`avg`/`min`/`max`/`count`/`empty`), while record write APIs accept human-readable field names and option labels. Three built-in AI Assistant triggers (`AI Analyze Table`, `AI Formula Helper`, `AI One-Sentence Table Generator`) launch DooTask AI with live table context.
- **Public Read-Only Sharing & Real-Time Sync**: Publish read-only share links at `/apps/tables/s/{token}` with optional password protection, expiration date, view binding, `.xlsx` export toggle, and `?embed=1` iframe embedding. Internal edits sync live via SSE with optimistic-locking record versions.
- **5 Built-in Templates**: Procurement & Supply Chain, Lightweight Inventory, Content Editorial Calendar, Product Feature Tracker, and Event Budget & ROI—each preconfigured with multiple saved views and conditional formatting alerts.
