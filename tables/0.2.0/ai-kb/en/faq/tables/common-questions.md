---
id: tables-common.faq
title: DooTask Tables FAQ (Formulas, AI Writes, Public Sharing & Conflicts)
type: faq
feature: tables
scope: end-user
locale: en
aliases:
  - How to fix circular reference formula errors
  - How to handle 409 VERSION_CONFLICT errors
  - Why does a public share link return 403 or 410
  - Does AI need field_id when creating or updating records
  - How to disable sample workbooks on first startup
related_tools: [validate-formula, query-table, get-table-share, ping]
related_pages: [application]
prerequisites:
  - The tables plugin is installed
last_verified: "0.2.0"
---

# DooTask Tables FAQ

## Does AI have to pass internal `field_id` and select option IDs when writing records?
No. Starting in v0.2.0, `create-record`, `batch-create-records`, and `update-record` automatically resolve `cells` keys by exact `field.id`, exact `field.name`, or case-insensitive trimmed `field.name`, and map `select`/`multi_select` option labels to their option IDs. For filtering, grouping, and aggregations, call `query-table` (`POST /api/tables/{id}/query`).

## Why does a public share link return 403, 404, or 410?
- **403 `PASSWORD_REQUIRED` / `INVALID_PASSWORD`**: The share link is password-protected. Provide the password in the gate form (or via `X-Share-Password` header / `?password=` query parameter for API calls).
- **410 `SHARE_EXPIRED`**: The link passed its configured `expires_at` deadline. Extend or clear the expiration in the table's Public Share settings.
- **404 `SHARE_NOT_FOUND`**: Sharing is disabled, the table was deleted, or the share token was rotated. Request the latest link from the table owner.

## What causes a `CIRCULAR_REF` error when saving a formula field?
A formula directly references itself (e.g., `{A} + 1`) or creates a cycle across multiple formula columns (`A → B → A`). Update the formula dependencies so they form an acyclic dependency graph (DAG).

## How should I handle `409 VERSION_CONFLICT` during concurrent edits?
Every record tracks an incrementing `version`. If another collaborator modified the row first, the server rejects the stale write and returns the latest record in `error.latest`. Refresh the row and re-apply your change so no edits are silently lost.

## How do I configure administrators or start with an empty workspace?
- **Administrators**: Set `TABLES_ADMIN_USER_IDS` in the plugin settings and restart the app. If left empty, DooTask system administrators (`admin` role) automatically have admin privileges.
- **Empty Workspace**: Set `TABLES_SKIP_SEED` to `true` in plugin settings (only applies on initial startup when the database has no workbooks).
