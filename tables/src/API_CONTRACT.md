# DooTask Tables (`tables`) — Shared Backend ↔ Frontend API Contract

All API endpoints are served by the MoonBit Native server at `/api/*` (nginx strips `/apps/tables/` prefix, so browser calls `/apps/tables/api/*` and `doo app call` calls `http://tables:3000/api/*`).

## Authentication & Response Envelope
- Authenticated endpoints require `Authorization: Bearer <dta_...>` (resolved via `dootask/tools/server` `get_user_info()`).
- Exceptions that do NOT require auth: `GET /api/health`, `GET /api/exports/:token` (single-use/short-lived token in path), and static frontend assets.
- For SSE (`GET /api/tables/:id/events`), browser `EventSource` cannot set custom headers, so accept `?token=<short_sse_token>` obtained from `POST /api/sse-token` (or standard Bearer header for non-browser clients).
- JSON responses:
  - Success: `{ "ok": true, "data": <payload> }` (HTTP 200/201)
  - Error: `{ "ok": false, "error": { "code": "<CODE>", "message": "<human message>" } }` (HTTP 400/401/403/404/409/500)

## Data Models

### FieldType (10 types)
`"text" | "number" | "select" | "multi_select" | "date" | "checkbox" | "member" | "url" | "task" | "formula"`

### FieldConfig (JSON object per field)
- `number`: `{ "format": "number" | "currency" | "percent", "precision": 0..4, "currency": "¥" | "$" }`
- `select` / `multi_select`: `{ "options": [{ "id": "opt_1", "label": "待审批", "color": "amber" | "green" | "blue" | "red" | "purple" | "gray" | "cyan" }] }`
- `formula`: `{ "expression": "{单价} * {数量}", "format": "number" | "currency" | "percent" | "text", "precision": 2, "currency": "¥" }`
- `date`: `{ "include_time": false }`
- `member`: `{ "multiple": false }`
- `width`: optional pixel width (default 150)

### Field
```json
{
  "id": "fld_xxx",
  "table_id": "tbl_xxx",
  "name": "单价",
  "type": "number",
  "config": { "format": "currency", "precision": 2, "currency": "¥" },
  "width": 140,
  "sort_order": 1,
  "is_primary": false
}
```

### Record
```json
{
  "id": "rec_xxx",
  "table_id": "tbl_xxx",
  "cells": { "fld_name": "MacBook Pro", "fld_price": 14999, "fld_qty": 2 },
  "computed": { "fld_total": { "ok": true, "value": 29998 } },
  "linked_task_id": 0,
  "version": 1,
  "sort_order": 0,
  "created_by": 1,
  "updated_by": 1,
  "created_at": "2026-12-25T07:00:00Z",
  "updated_at": "2026-12-25T07:00:00Z"
}
```
Note on `cells` for specific types:
- `text` / `url` / `date`: `string` (`""` when empty)
- `number`: `number | null`
- `checkbox`: `boolean`
- `select`: `string` (option `id` or `label`, empty `""` when unset)
- `multi_select`: `string[]`
- `member`: `Array<{ userid: number, nickname: string, userimg?: string }>`
- `task`: `{ id: number, name: string, project_id?: number } | null`
- `formula`: NOT stored in `cells`; always returned in `computed[field_id]` (computed by `dootask/formula` using field names mapped from `cells`, with `{ "ok": true, "value": ... }` or `{ "ok": false, "error": { "code": "...", "message": "..." } }`).

### Workbook & Table
```json
// Workbook
{
  "id": "wb_xxx",
  "name": "采购与供应链台账",
  "icon": "shopping-cart",
  "description": "含单价、数量、含税总价与交付倒计时公式",
  "created_by": 1,
  "created_at": "...",
  "updated_at": "...",
  "tables": [
    { "id": "tbl_xxx", "workbook_id": "wb_xxx", "name": "采购申请明细", "record_count": 6, "sort_order": 0 }
  ]
}
```

## Endpoints

### System & Auth
- `GET /api/health` → `{ "ok": true, "data": { "status": "ok", "engine": "moonbit-native", "version": "0.1.0" } }`
- `GET /api/ping` → Auth required. `{ "ok": true, "data": { "user": { "userid", "nickname", "userimg", "is_admin" }, "engine": "moonbit-native", "formula_functions": 50 } }`
- `POST /api/sse-token` → Auth required. `{ "ok": true, "data": { "token": "<60s_token>" } }`

### Templates & Workbooks
- `GET /api/templates` → List 5 built-in templates (`procurement`, `inventory`, `content_calendar`, `feature_tracker`, `event_budget`) with `id`, `name`, `name_en`, `description`, `description_en`, `icon`, `field_count`, `formula_count`, `sample_rows`.
- `GET /api/workbooks` → List all workbooks with nested table summaries.
- `POST /api/workbooks` → Body `{ "name", "description"?, "icon"?, "template_id"? }` → Creates workbook (from template if `template_id` provided, or with 1 default table).
- `PATCH /api/workbooks/:id` → Body `{ "name"?, "description"?, "icon"? }`
- `DELETE /api/workbooks/:id` → Deletes workbook and cascades tables/fields/records.

### Tables
- `POST /api/workbooks/:workbookId/tables` → Body `{ "name", "template_id"?, "fields"?, "records"? }` (supports creating blank table, from template, OR bulk import from parsed Excel/CSV!).
- `GET /api/tables/:id` → Returns full table payload: `{ "table": {...}, "fields": Field[], "records": Record[], "views": ViewConfig[] }` (all `computed` formula cells freshly evaluated via `dootask/formula`!).
- `PATCH /api/tables/:id` → Body `{ "name"?, "views"? }` (persists view configs like group_by, kanban_field_id, filters, sorts).
- `DELETE /api/tables/:id`

### Fields
- `POST /api/tables/:tableId/fields` → Body `{ "name", "type", "config"?, "width"? }`. If `type == "formula"`, validates expression + checks circular references via `dootask/formula` (returns 400 on syntax/cycle error) and recomputes all rows!
- `PATCH /api/fields/:id` → Body `{ "name"?, "type"?, "config"?, "width"?, "sort_order"? }`. Re-validates formulas & cycles on change.
- `DELETE /api/fields/:id`
- `POST /api/tables/:tableId/fields/reorder` → Body `{ "field_ids": string[] }`

### Records
- `POST /api/tables/:tableId/records` → Body `{ "cells": { ... } }` → Evaluates formulas via `dootask/formula`, saves, broadcasts SSE `record.created`, returns created `Record`.
- `POST /api/tables/:tableId/records/batch` → Body `{ "rows": Array<{ "cells": { ... } }> }` → Batch import (used by Excel/CSV import into existing table), returns `{ "created": number }`.
- `PATCH /api/records/:id` → Body `{ "cells": { ... }, "version"?: number }` → Optimistic lock check (if `version` provided and mismatches current, returns 409 `VERSION_CONFLICT` with latest record), merges `cells`, recomputes formulas via `dootask/formula`, increments `version`, broadcasts SSE `record.updated`, returns updated `Record`.
- `DELETE /api/records/:id` → Deletes record, broadcasts SSE `record.deleted`.
- `POST /api/tables/:tableId/records/batch-delete` → Body `{ "ids": string[] }`

### Formula Utilities (Server-side verification)
- `POST /api/formulas/validate` → Body `{ "expression": string, "fields": string[] }` → Returns `ValidationResult` from `dootask/formula`.
- `GET /api/formulas/functions` → Returns `list_functions()` metadata array.

### Real-time SSE
- `GET /api/tables/:id/events?token=<sse_token>` → `Content-Type: text/event-stream`. Emits `event: connected`, `event: record.created`, `event: record.updated`, `event: record.deleted`, `event: schema.updated`, plus `: keepalive` comment every 25s.

### Export Short-Link Relay (Host-compatible `.xlsx` download)
- `POST /api/exports` → Auth required. Body: `{ "filename": "tables-xxx.xlsx", "content_base64": "<base64>", "mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }` → Stores in memory with 60s TTL (max 10MB), returns `{ "token": "<random_hex>", "download_path": "/apps/tables/api/exports/<token>" }`.
- `GET /api/exports/:token` → Serves raw bytes with `Content-Type` and `Content-Disposition: attachment; filename="..."` and deletes/expires after TTL.

### DooTask Collaboration Helpers
- `GET /api/dootask/dialogs` → Proxies user's DooTask dialogs via `dootask/tools/server` (`get_dialog_list()`) for "Share Summary to Group" picker.
- `POST /api/tables/:id/share-dialog` → Body `{ "dialog_id": number, "title"?: string, "summary": string }` → Sends summary message to DooTask dialog via `send_text_message(dialog_id, text)` (`/api/dialog/msg/sendtext`).


---

## v0.2.0 Additions (AI Bidirectional + Image Field + Conditional Formatting + Multi-View + Public Read-Only Share)

### 1. New FieldType: `"image"` (11 field types total)
- `FieldType`: `"text" | "number" | "select" | "multi_select" | "date" | "checkbox" | "member" | "url" | "task" | "formula" | "image"`
- Cell value for `"image"`: `Array<{ "url": string, "path"?: string, "name"?: string }>` (normalized on write; accepts string URL, string[], or object[]).
- Frontend uses `@dootask/tools` `selectImage()` to pick/upload images inside host (with URL fallback in standalone mode) and `previewImage(urls, index)` to preview.

### 2. AI-Friendly Writes (Backward-Compatible)
On `POST /api/tables/:tableId/records`, `POST /api/tables/:tableId/records/batch`, and `PATCH /api/records/:id`:
- Each key in `cells` is matched first against `field.id`; if not found, matched against `field.name` (exact match, then case-insensitive trim fallback).
- For `select` fields: if value matches an option `label`, automatically normalize to that option's `id`.
- For `multi_select` fields: if string elements match option `label`s, automatically normalize to option `id`s.

### 3. AI Query & Aggregation Endpoint (`POST /api/tables/:id/query`)
Auth required. Designed for DooTask AI Assistant (`doo app call`) to filter, sort, paginate, and aggregate without pulling entire tables into context.
- Request body:
  ```json
  {
    "keyword": "optional search keyword",
    "filters": [
      { "field": "品类 or fld_id", "operator": "eq|neq|contains|not_contains|gt|gte|lt|lte|is_empty|is_not_empty", "value": "硬件设备" }
    ],
    "sort": { "field": "含税总价 or fld_id", "direction": "asc|desc" },
    "group_by": "optional field name or field id",
    "aggregations": [
      { "field": "含税总价 or fld_id", "op": "sum|avg|min|max|count|empty" }
    ],
    "limit": 50,
    "offset": 0,
    "include_records": true
  }
  ```
- Response:
  ```json
  {
    "ok": true,
    "data": {
      "table": { "id": "tbl_xxx", "name": "采购申请明细" },
      "total": 6,
      "matched": 3,
      "aggregations": { "含税总价.sum": 99072.26 },
      "groups": [
        { "key": "硬件设备", "count": 3, "aggregations": { "含税总价.sum": 99072.26 } }
      ],
      "records": [
        {
          "id": "rec_xxx",
          "version": 1,
          "values": { "采购项目": "MacBook Pro 14\" M4 研发工作站", "品类": "硬件设备", "含税总价": 64405.71 }
        }
      ]
    }
  }
  ```

### 4. Conditional Formatting (`format_rules`) & Multi-View (`views`)
- `tables` table adds idempotent column `format_rules_json TEXT NOT NULL DEFAULT '[]'` (via `PRAGMA table_info` migration).
- `GET /api/tables/:id` returns `format_rules: FormatRule[]` alongside `views: ViewConfig[]`.
- `PATCH /api/tables/:id` accepts `{ "name"?, "views"?, "format_rules"? }` and broadcasts SSE `schema.updated`.
- `FormatRule` schema:
  ```json
  {
    "id": "rule_xxx",
    "name": "高额预算预警",
    "expression": "{含税总价} > 20000",
    "target_field_id": null,
    "style": "amber",
    "enabled": true
  }
  ```
  (`style`: `"amber" | "red" | "green" | "blue" | "purple"`; `target_field_id: null` highlights entire row, non-null highlights specific cell).
- `ViewConfig` adds `"hidden_field_ids"?: string[]` (array of hidden field IDs for per-view column visibility). Multiple custom Grid/Kanban views can be created, renamed, duplicated, and deleted.

### 5. Public Read-Only Share Page (`/apps/tables/s/:token`)
- DB table `table_shares` (idempotent `CREATE TABLE IF NOT EXISTS`): `id`, `table_id UNIQUE`, `token UNIQUE`, `enabled`, `password_hash`, `expires_at`, `view_id`, `allow_export`, `created_by`, `created_at`, `updated_at`.
- Authenticated management endpoints:
  - `GET /api/tables/:id/share` → `{ "ok": true, "data": ShareConfig }` (`{ enabled, token, has_password, expires_at, view_id, allow_export, share_path }`)
  - `PUT /api/tables/:id/share` → Body `{ enabled, password?, clear_password?, expires_at?, view_id?, allow_export? }` → returns updated `ShareConfig`.
  - `POST /api/tables/:id/share/rotate` → regenerates `token`, returns updated `ShareConfig`.
- Unauthenticated public endpoint:
  - `GET /api/public/tables/:token` (optional header `X-Share-Password` or query `?password=`)
    - Not found / disabled → HTTP 404 `{ "ok": false, "error": { "code": "SHARE_NOT_FOUND", "message": "..." } }`
    - Expired (`expires_at` non-empty and `< now`) → HTTP 410 `{ "ok": false, "error": { "code": "SHARE_EXPIRED", "message": "..." } }`
    - Password required & missing/wrong → HTTP 403 `{ "ok": false, "error": { "code": "PASSWORD_REQUIRED" | "INVALID_PASSWORD", "message": "...", "table_name": "..." } }`
    - Success → HTTP 200 `{ "ok": true, "data": { "table": { "id", "name" }, "fields": [...], "records": [...], "views": [...], "format_rules": [...], "share": { "view_id", "allow_export", "expires_at" } } }` (applies view filters/sorts if `view_id` set, or returns full views so frontend renders the configured read-only view; strips internal user emails).
- Health version bumped to `"0.2.0"`.
