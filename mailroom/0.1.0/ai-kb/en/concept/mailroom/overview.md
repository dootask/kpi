---
id: mailroom.concept.overview
title: Mailroom Core Capabilities and Security Model
type: concept
feature: mailroom
scope: end-user
locale: en
aliases:
  - what does mailroom do
  - parcel lifecycle statuses
  - why valuable parcels forbid proxy pickup
related_tools: [getMe, getDashboard, listMyParcels, getShelfLoad, listOverdueParcels, draftDispatch]
related_pages: [application]
last_verified: "0.1.0"
---

# Mailroom Overview & Security Model

Mailroom manages multi-campus inbound parcel receiving, shelf storage, verified pickup, mispickup disputes, outbound shipping cost allocation, and shift inventory counts.

## 1. Roles & Strict Site Isolation
- **Employee**: View personal parcels and live pickup codes, rotate codes, authorize/revoke one-time proxy grants (non-valuable only), and submit outbound shipping requests.
- **Front Desk Clerk**: Restricted to assigned site(s) for batch scan intake, relocation, unclaimed reassignment, code verification, and inventory counts. **Zero cross-site leakage**: scanning a waybill from another site returns a sanitized not-found error without exposing recipient or shelf details.
- **Site Supervisor**: Handles mispickup disputes, witnesses physical returns to reissue pickup codes, reviews counts, and approves carrier returns within assigned site(s).
- **Finance**: Views and exports outbound shipping bills and department cost allocations without accessing private personal parcel details.
- **Administrator**: Manages sites, shelves, photo retention policies, short-code cooldown limits, and role bindings.

## 2. Core Invariants
- **Valuable parcels reject proxy grants**: Always require in-person recipient confirmation.
- **Immediate code invalidation**: Reassignment, proxy revocation, code rotation, batch voiding, or pickup completion immediately invalidates old codes (HTTP 410).
- **Brute-force cooldown**: Repeated invalid short-code attempts per site trigger temporary cooldown locks (HTTP 429).
