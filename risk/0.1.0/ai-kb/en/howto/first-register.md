---
id: risk-howto-first-register-en
locale: en
feature: first-register
related_tools:
  - createRiskDraft
  - previewImport
last_verified: 2026-12-29
---

# Creating Your First Risk Register, CSV Import Preview, and Activation

## Role Prerequisites
- Business risk owners and risk administrators may create drafts and preview CSV imports. Activation requires an authorized user via UI confirmation.

## Steps
1. Call `createRiskDraft` or click **New Risk** in the Risk Register with business objective, risk event, cause, consequence, category, owner, and applicable period.
2. For bulk intake, prepare a UTF-8 BOM CSV file and call `previewImport` to inspect row-level validation errors before human commit.
3. Review suspected duplicate hints; administrators can perform cycle-safe merges that preserve the old code as an alias.
4. Assign a valid owner and activate the draft into `active`.

## Example Input & Expected Output
- **Input**: `createRiskDraft` with title "Single-Source Key Supplier", event "Packaging line halt", cause "No backup vendor qualified", consequence "Production stoppage and SLA breach".
- **Expected**: Returns a `draft` risk record at `version: 1`.

## Failure Recovery
- If activation returns `422 OWNER_REQUIRED`, update the draft with an assigned business owner from the organization directory and retry.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: AI must not activate, merge, or close risks, nor bypass preview to import malformed rows.
- **Counterexample**: A CSV row missing `cause` or `owner_id` is isolated in preview row errors without creating partial formal risks.
