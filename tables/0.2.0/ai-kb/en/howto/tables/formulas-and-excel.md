---
id: tables-formulas-and-excel.howto
title: How to Write Formulas, Conditional Formatting, Multi-Views, and Excel Paste/Export
type: howto
feature: tables
scope: end-user
locale: en
aliases:
  - How to write formula columns in Tables
  - How to configure conditional formatting rules
  - How to paste rows from Excel or Feishu
  - How to create custom views and image fields
related_tools: [validate-formula, list-formula-functions, create-field, update-table, create-table, batch-create-records]
related_pages: [application]
prerequisites:
  - Any table is open inside a workbook
last_verified: "0.2.0"
---

# How to Write Formulas, Conditional Formatting, Multi-Views, and Excel Paste/Export

## Live Formula Columns
1. Click **+ Add Field** in the table header and select type **`formula`**, or click **AI Formula Helper** inside the formula editor to generate an expression with the DooTask AI Assistant.
2. Reference other columns in the same table using `{Field Name}`, for example:
   - Tax-inclusive total: `ROUND({单价} * {数量} * (1 - {折扣}) * 1.13, 2)`
   - Budget threshold: `IF({含税总价} > 20000, "需总监审批", "常规审批")`
   - Inventory reorder alert: `IF({当前库存} <= 0, "缺货停售", IF({当前库存} < {安全库存}, "低于安全库存", "库存健康"))`
   - Delivery countdown: `IF(EMPTY({期望交付日}), "-", CONCAT(DATEDIF(TODAY(), {期望交付日}, "D"), " 天"))`
   - Image check: `IF(EMPTY({凭证图片}), "Missing", "Attached")`
3. 50 built-in functions across 4 categories:
   - **Math**: `SUM`, `AVG`/`AVERAGE`, `MIN`, `MAX`, `ROUND`, `FLOOR`, `CEIL`, `ABS`, `INT`, `MOD`, `POWER`, `SQRT`, `COUNT`, `COUNTA`
   - **Logic**: `IF`, `IFS`, `AND`, `OR`, `NOT`, `EMPTY`/`ISBLANK`, `COALESCE`/`IFBLANK`, `IFERROR`, `SWITCH`
   - **Text**: `CONCAT`, `LEN`, `LEFT`, `RIGHT`, `MID`, `UPPER`, `LOWER`, `TRIM`, `CONTAINS`, `REPLACE`, `SUBSTITUTE`, `SPLIT`, `TEXT`, `VALUE`
   - **Date**: `TODAY`, `NOW`, `YEAR`, `MONTH`, `DAY`, `DATEDIF`, `DATEADD`, `FORMAT_DATE`
4. The backend validates syntax, referenced fields, and circular dependencies on save. `select` fields evaluate to their option display label, and `image` fields evaluate to their URL string (or `EMPTY` when no images are attached).

## Conditional Formatting (`format_rules`)
1. Open **Conditional Formatting** from the toolbar and add a rule with a boolean MoonBit formula expression, e.g. `{含税总价} > 20000` (`amber`) or `{当前库存} < {安全库存}` (`red`).
2. Choose full-row highlight (`target_field_id: null`) or a single column, pick a style (`amber`, `red`, `green`, `blue`, `purple`), and save via `PATCH /api/tables/{id}` for zero-latency Wasm-GC highlighting.

## Multi-View Manager (`views`) & Image Field (`image`)
- **Multiple Saved Views**: Create multiple Grid or Kanban views per table (e.g., All Items, Pending Approval, Approval Board), each persisting its own filters, sorts, grouping, and `hidden_field_ids`.
- **Image Field**: Add an `image` column to upload/select images natively via DooTask (`selectImage`) or enter URLs in standalone mode, and click thumbnails to inspect in full screen (`previewImage`). API writes normalize single URLs, URL arrays, or `{url, path?, name?}` objects automatically.

## Excel / Feishu Clipboard Paste & `.xlsx` Import/Export
- **Multi-Row Clipboard Paste (`Ctrl+V`) & Keyboard Navigation**: Select any starting cell in Grid view and paste tab-separated multi-row/multi-column blocks directly from Excel, WPS, or Feishu. Navigate continuously with `Tab`, `Shift+Tab`, `Enter`, and arrow keys.
- **Import**: Upload `.xlsx` or `.csv` files to create a new table or append rows to an existing table.
- **True `.xlsx` Export**: Exports live formula results to a real `.xlsx` workbook via a 60-second short-link relay compatible with Web, Electron, and mobile apps.
