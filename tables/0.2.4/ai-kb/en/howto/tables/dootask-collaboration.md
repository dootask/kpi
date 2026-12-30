---
id: tables-dootask-collaboration.howto
title: How to Query Tables with AI, Share Public Read-Only Links, and Collaborate in DooTask
type: howto
feature: tables
scope: end-user
locale: en
aliases:
  - How does AI query and aggregate Tables data
  - How to publish a public read-only table link or iframe embed
  - How to link DooTask tasks and share summaries to group chats
related_tools: [query-table, create-record, update-record, get-table-share, update-table-share, rotate-table-share, list-dootask-dialogs, share-table-to-dialog]
related_pages: [application]
prerequisites:
  - DooTask Tables is open inside DooTask
  - Group summary sharing and task linking require `dialog/lists`, `dialog/msg/sendtext`, and `project/lists` permissions
last_verified: "0.2.2"
---

# How to Query Tables with AI, Share Public Read-Only Links, and Collaborate in DooTask

## AI Querying, Aggregation & Friendly Writes
1. **Server-Side Query & Aggregation (`query-table`)**: AI assistants should prefer `POST /api/tables/{id}/query` over fetching entire tables:
   - Supports full-text `keyword` search and combined `filters` (`eq`, `neq`, `contains`, `not_contains`, `gt`, `gte`, `lt`, `lte`, `is_empty`, `is_not_empty`) evaluated against both raw `cells` and `computed` formula values.
   - Supports `sort`, `group_by`, and `aggregations` (`sum`, `avg`, `min`, `max`, `count`, `empty`).
   - Set `include_records: false` for summary-only queries. Returned `records[].values` use human-readable field names, resolved select labels, and evaluated formula results to minimize token usage.
2. **Human-Readable Record Writes**: `create-record`, `batch-create-records`, and `update-record` accept either `field.id` or `field.name` (exact or case-insensitive trimmed fallback) in `cells`, and automatically map `select` / `multi_select` option labels to their option IDs.
3. **In-App AI Triggers**: Use **AI Analyze Table** (toolbar), **AI Formula Helper** (formula editor), or **AI One-Sentence Table Generator** (sidebar) to invoke the DooTask AI Assistant directly with current table context.

## Public Read-Only Share Page & Iframe Embed
1. Click **Public Share** in the table toolbar and toggle sharing on (`PUT /api/tables/{id}/share`) to generate a read-only URL `/apps/tables/s/{token}`.
2. Configure access controls as needed:
   - **Password Gate**: Set a password (hashed with salted SHA-256 on the server); clear it anytime with `clear_password: true`.
   - **Expiration (`expires_at`)**: Automatically returns `410 SHARE_EXPIRED` once past the configured UTC timestamp.
   - **View Binding (`view_id`)**: Restricts public output to the bound view's filters and sorts so internal or unapproved rows stay hidden.
   - **Export Toggle (`allow_export`)**: Allow or disallow guest `.xlsx` downloads.
   - **Rotate Link (`rotate-table-share`)**: Immediately revokes the old token and issues a new one. Internal member emails are always stripped from public responses.
3. **Iframe Embedding**: Copy the `?embed=1` iframe snippet from the share dialog to embed a clean read-only table in external docs or portals.

## DooTask Tasks, Group Summaries & Live Collaboration
- **Link DooTask Tasks**: Use a `task` column or the record detail action to link or create DooTask tasks with clean HTML paragraph formatting; `linked_task_id` and task titles stay synced on the record.
- **Share Summary to Group Chat**: Open **Share → Share to Group**, pick a target group via the native DooTask group selector, and send the auto-generated summary (`share-table-to-dialog`).
- **Live Sync (SSE)**: Open tables stream `record.created`, `record.updated`, `record.deleted`, and `schema.updated` events in real time.
