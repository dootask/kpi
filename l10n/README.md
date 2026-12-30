# Localization

A collaborative software localization workspace designed to replace passing raw language files back and forth across engineering, translation, and QA teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Localization Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Lossless Round-Trip Engine**: Import and export nested/flat JSON (strictly distinguishing literal dotted keys like `"a.b"` from nested paths `a/b`), YAML (preserving comments, key order, and formatting), GNU gettext PO (preserving comments and plural forms), and XLIFF 1.2 (with XXE and nesting-depth protection). Unmodified exports stay byte-for-byte identical to the source file.
- **Import Diff Preview**: Inspect newly added, modified, removed, duplicate, and suspected renamed keys before confirming an incremental merge.
- **Translation Workbench & Review Workflow**: Full lifecycle from `untranslated` → `draft` → `pending_review` → `approved` / `rejected`. Source changes retain existing translations while clearing approval (`needs_update`). Concurrent edits and stale approvals are detected via optimistic versioning (`409 Conflict`) with a three-way diff.
- **Automated Quality Gates**: Per-project checks for printf placeholders (`%s`, `%1$s`), braces/ICU variables (`{name}`, `{count, plural, ...}`), paired HTML tags, quotes, leading/trailing whitespace & newlines, required plural forms, and forbidden/do-not-translate glossary terms. Hard errors block release; soft warnings require a waiver reason.
- **Glossary & Project-Isolated Memory**: Maintain team terminology and do-not-translate terms alongside project-scoped exact and fuzzy translation memory suggestions (labeled by source and never auto-approved).
- **Scoped Roles & Immutable Releases**: Assign Project Admins, Developers, Translators (restricted strictly to authorized target locales), and Reviewers. Freeze immutable release snapshots, export per-locale bundles, full ZIP archives, UTF-8 BOM glossary CSVs, missing-key reports, and printable release checklists.
