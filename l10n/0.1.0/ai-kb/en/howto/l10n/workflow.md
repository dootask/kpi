---
id: l10n.workflow.howto.en
title: Lossless Import, Placeholder QA Protection, and Freezing Releases
type: howto
feature: l10n
scope: end-user
locale: en
aliases:
  - How to import JSON or YAML translation files
  - How does placeholder variable protection work
  - How to freeze and export a localization release
  - How to configure fallback and plural translations
related_tools: [checkTranslation, listMissingUnits, getReleaseCoverage]
related_pages: [application]
prerequisites:
  - Source import requires Project Admin or Developer role
  - Freezing releases requires Project Admin role
negative:
  - Does not import Word, PDF, or unsupported binary localization formats
  - Never emits empty strings to disguise untranslated entries
last_verified: v0.1.0
---

# Source Import, QA Gates, and Release Guide

## 1. Lossless Source Import

1. Open the **Projects** tab and click **Import Source** on a component (or **Add Component** for JSON, YAML, PO, or XLIFF 1.2).
2. Upload or paste your source file and click **Preview Import Diff** to inspect added, updated, removed, duplicate, and suspected renamed keys.
3. Literal dotted JSON keys (such as `"a.b"`) and nested paths (`a -> b`) are tracked distinctly without silent flattening. Confirm to merge incrementally while preserving original BOM, comments, escapes, and line endings.

## 2. Translation Workbench & Variable Protection

1. Open **Workbench** and choose an authorized target locale. Matching glossary terms and project-isolated TM suggestions appear on the right.
2. Live QA validates `{name}` / ICU expressions, printf specifiers (`%s`, `%1$s`), paired HTML tags, do-not-translate/forbidden terms, and required CLDR plural forms.
3. **Hard Errors**: Dropping a variable such as `{name}` from `"Hello {name}"` blocks both approval and release.
4. **Soft Warnings**: Unpaired quotes, whitespace/newline mismatches, or length warnings can be approved only after entering a waiver reason.

## 3. Freezing Releases & Exports

1. Review per-locale coverage and blockers in **QA & Releases**, then click **Freeze Release**.
2. Strict mode blocks any missing translations by default; when zero hard QA errors remain, administrators may explicitly choose **Fallback to Source** so untranslated entries fall back to source text rather than empty strings.
3. Frozen snapshots are permanently read-only and exportable as per-locale lossless files, full ZIP bundles, UTF-8 BOM glossary CSVs, missing-key CSVs, or printable checklists.
