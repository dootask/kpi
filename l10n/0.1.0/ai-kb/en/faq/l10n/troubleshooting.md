---
id: l10n.troubleshooting.faq.en
title: Troubleshooting QA Blocks, Plural Fallbacks, 409 Conflicts, and Unsupported Formats
type: faq
feature: l10n
scope: end-user
locale: en
aliases:
  - Why is approval blocked due to missing variable
  - Why did save or review return 409 Conflict
  - How do plural forms and missing fallbacks work
  - Which file formats are unsupported
  - Why does batch export return 403 Forbidden
related_tools: [checkTranslation, listMissingUnits, getReleaseCoverage]
related_pages: [application]
prerequisites: []
negative:
  - XLIFF files containing DOCTYPE or external entities (XXE) are rejected
  - Files deeper than 64 nesting levels or larger than 10 MB are rejected
  - Formats outside JSON, YAML, PO, and XLIFF 1.2 are not supported directly
last_verified: v0.1.0
---

# Troubleshooting Common Localization Blocks

## 1. Why is a translation missing `{name}` blocked from approval and release?

Placeholder mismatches (`{name}`, `{{var}}`, ICU plural, `%s`, `%1$s`), unbalanced HTML tags, missing required plural forms, and forbidden/do-not-translate glossary violations are **hard QA errors** that cannot be waived. Restore the required variable or tag before approving.

## 2. Why does saving or approving return `409 Conflict`?

Optimistic version checks compare both translation `version` and unit `source_rev`. If the source text changed or another contributor updated the entry after you loaded it, the server returns `409 Conflict` with a three-way diff (original source, current source, server translation, and your input) so stale approvals cannot slip through.

## 3. How are plural forms and missing translations handled on export?

- Plural units enforce required CLDR slots for the target locale (for example, English requires both `one` and `other`).
- Releases block missing translations by default. If **Fallback to Source** is explicitly selected (with zero hard QA errors), missing entries export the source text and never emit empty strings `""`.

## 4. Which files or formats are rejected?

Only **JSON, YAML, GNU gettext PO, and XLIFF 1.2** are supported natively. Files containing XML `<!DOCTYPE` or `<!ENTITY` (XXE protection), exceeding 64 levels of nesting or 10 MB, or using unsupported formats (`.strings`, `.arb`, `.docx`, `.xlsx`) are rejected.

## 5. Why did export return `403 Forbidden`?

Translators and reviewers can only edit or export locales explicitly granted in their authorized locale list. Requesting an unauthorized locale or an unrestricted full-project ZIP returns `403 Forbidden`.
