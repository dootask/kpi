---
id: tables-entry.menu-map
title: DooTask Tables Navigation & Entry Points
type: menu-map
feature: tables
scope: end-user
locale: en
aliases:
  - Where to open DooTask Tables
  - Where are AI triggers and public sharing in Tables
related_tools: [ping, list-workbooks, get-table-share]
related_pages: [application]
prerequisites:
  - The tables plugin is enabled in the App Store
last_verified: "0.2.1"
---

# DooTask Tables Navigation & Entry Points

## Entry Points
- **Applications → Tables**: Available in the DooTask left application menu at `/apps/tables/`, supporting immersive full-page tabs and standalone popout windows (`popout`).
- **Public Read-Only Share Page**: Once sharing is enabled for a table, external viewers or embedded docs can open `/apps/tables/s/{token}` (append `?embed=1` to hide outer chrome for iframe embedding).

## Workspace Layout
- **Left Sidebar (Workbooks & Tables)** (resizable splitter with saved width and double-click reset): Switch workbooks, instantiate any of the 5 built-in templates, launch **AI One-Sentence Table Generator**, or create/import new tables.
- **Top View Bar & Toolbar**:
  - **Multi-View Tabs**: Switch between saved Grid and Kanban views; create, rename, duplicate, or delete views and toggle column visibility (`hidden_field_ids`).
  - **Conditional Formatting**: Manage MoonBit boolean formula rules (`format_rules`) for row or cell highlighting.
  - **AI Analyze Table**: Open the DooTask AI Assistant preloaded with the current table's schema and query context.
  - **Import / Export & Sharing**: Import `.xlsx`/`.csv`, export true `.xlsx`, share summaries to DooTask group chats, or configure **Public Read-Only Share** (password, expiration, view binding, export toggle, iframe embed snippet).
- **Main Data Canvas**: Inline cell editing, image upload & lightbox preview, multi-row `Ctrl+V` clipboard paste from Excel/Feishu, `Tab`/`Shift+Tab`/`Enter`/arrow-key navigation, create-record drawer with live formula preview, formula editor with **AI Formula Helper**, and linked DooTask task shortcuts.
