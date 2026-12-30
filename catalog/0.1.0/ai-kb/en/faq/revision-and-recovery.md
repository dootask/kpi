---
id: catalog-revision-and-recovery.faq
title: FAQ on SKU Archiving, Attribute Type Changes, License Revocation, and Export Recovery
type: faq
feature: catalog
locale: en
related_tools: [listProductRevisions, listProductAttributes, getJob]
last_verified: "0.1.0"
---

# FAQ on SKU Archiving, Attribute Type Changes, License Revocation, and Export Recovery

## Role Prerequisites
Admins, editors, and reviewers can consult this FAQ; state-changing governance operations must be confirmed by authorized humans in the UI.

## Frequently Asked Questions

### 1. Does archiving a product release its SKU codes for reuse?
**No.** Archiving transitions the product and its SKUs to `archived` while keeping `sku_code` permanently reserved so historical exports and audit trails remain intact.

### 2. Can an attribute type be changed in place from number to text?
**No.** Type changes require creating a new `constraint_version` with explicit migration confirmation so published snapshots are never silently corrupted.

### 3. What happens when an external media asset license expires or is revoked?
Editing base product fields remains allowed, but channel exports and public share creation are immediately blocked with pinpoint errors naming the asset. Historical exports are flagged with a license risk indicator (offline copies cannot be remotely recalled).

### 4. Can I edit a typo directly inside a published revision?
**No.** Published revisions are immutable. Edit the product draft, submit a new revision, obtain independent review approval, and publish the new version.

### 5. After revoking a public share link, can an already-open page still fetch images?
**No.** All public share media requests are authenticated against the active share grant and immediately fail with a neutral 404 once revoked or expired.

## Failure Recovery
Inspect `getJob` for background export progress and `listProductRevisions` to compare revision snapshots.

## Prohibited Actions & Anti-Examples
- **Never** advise users to manually mutate frozen revision snapshots.
- **Never** distribute raw internal draft exports containing factory costs outside the organization.
