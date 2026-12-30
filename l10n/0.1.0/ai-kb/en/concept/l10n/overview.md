---
id: l10n.overview.concept.en
title: Localization Core Concepts, Workflow States, and Scope Isolation
type: concept
feature: l10n
scope: end-user
locale: en
aliases:
  - What is Localization workspace
  - What does needs_update status mean
  - How is translation coverage calculated
  - Is translation memory shared across projects
related_tools: [getDashboard, getReleaseCoverage, suggestMemory]
related_pages: [application]
prerequisites:
  - Signed in to workspace with project assignment
negative:
  - Private translation memory is never shared across projects
  - Unauthorized locales cannot be edited or batch exported
  - Frozen releases are immutable
last_verified: v0.1.0
---

# Localization Core Concepts

Localization is a collaborative software translation workspace designed around lossless file round-trips, automated quality gates, and immutable release snapshots.

## Workflow States & `needs_update`

Each key in a target locale progresses through:
- **`untranslated` → `draft` → `pending_review` → `approved` / `rejected`**.
- **`needs_update`**: Whenever a newer source file changes the source copy of an existing key, the workspace retains the previous translation for reference while clearing approval and marking it `needs_update`. Any stale review attempt against the outdated source revision is blocked with `409 Conflict` and a three-way diff.
- **`deprecated`**: Keys removed from newer source revisions are marked deprecated instead of hard-deleted and can be restored anytime.

## Coverage & Project-Isolated Memory

- **Coverage Formula**: `Approved active keys with zero hard QA errors / Total active keys` (deprecated keys are excluded).
- **Project-Isolated Translation Memory (TM)**: Approved translations feed only the owning project's TM. Suggestions never leak across projects, always display their origin key/component, and fuzzy matches are never auto-approved.
- **Locale-Scoped Roles**: Translators and reviewers are strictly limited to their authorized locale list; unauthorized edits or batch exports return `403 Forbidden`.
