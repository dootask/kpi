---
id: l10n.navigation.menu-map.en
title: Localization Workspace Navigation and Feature Map
type: menu-map
feature: l10n
scope: end-user
locale: en
aliases:
  - Where to find Localization app
  - Where are Workbench, Glossary, and QA Release tabs
  - Where to configure project members and authorized locales
related_tools: [getMe, listProjects, getProjectDetail]
related_pages: [application]
prerequisites:
  - Localization app is installed in the workspace application center
negative:
  - Anonymous users cannot access or download source language bundles
last_verified: v0.1.0
---

# Localization Navigation Map

Open **Localization** from the workspace Application Center. The top bar provides four primary views:

1. **Projects**: Review global KPIs, create/configure projects, assign organization members and authorized locales under **Members & Roles**, manage JSON/YAML/PO/XLIFF components, run **Import Source** diff previews, download single-locale lossless files, and generate authenticated deep-link QR / embed codes.
2. **Workbench**: Filter keys by component, locale, and status (`untranslated`, `needs_update`, `pending_review`, `qa_error`, `deprecated`). Desktop shows a virtualized key list, side-by-side bilingual editor with keyboard shortcuts (`⌘S` draft, `⌘↵` save & next, `Alt+↑/↓` navigate), live QA checks, and right-hand glossary & isolated TM suggestions, plus context/history/comments and one-click workspace task creation.
3. **Glossary & TM**: Maintain project terminology, do-not-translate terms, and forbidden phrases with UTF-8 BOM CSV export, or inspect the project's strictly isolated translation memory.
4. **QA & Releases**: Inspect per-locale coverage and click any blocker to jump directly into the Workbench, broadcast blocker counts to a notification group, export full ZIP or missing-key CSV reports, print A4 release checklists, and freeze immutable release snapshots.
