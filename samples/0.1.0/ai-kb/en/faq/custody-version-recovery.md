---
id: samples-faq-custody-version-recovery
locale: en
feature: custody-version-recovery
related_tools:
  - getSampleMetrics
  - countSampleRoom
  - listAuditEvents
last_verified: "2027-03-25"
---

# FAQ: Custody Conservation, Contention, Revocation & Recovery

## Role Prerequisites
- Authorized users may read `getSampleMetrics` (version pipeline separated from physical custody buckets); `countSampleRoom` and `listAuditEvents` require custodian/reviewer roles.

## Frequently Asked Questions
1. **How is physical custody conservation guaranteed?**
   - `Total Accepted Units == available + reserved + quarantine + sealed + on_loan + in_transit + at_customer + customer_retained + scrapped + lost`. All 10 buckets are strictly mutually exclusive with zero double counting.
2. **What happens if two users try to ship and borrow the same unit simultaneously?**
   - Both operations insert into `unit_claims(unit_id PRIMARY KEY)` inside a `BEGIN IMMEDIATE` transaction; only one succeeds and the second receives `409 UNIT_CLAIM_CONFLICT`.
3. **Does an inventory count delete missing units automatically?**
   - **No.** `countSampleRoom` freezes the expected in-room list and records `missing_units` under `discrepancy_pending` for human investigation—it never deletes or fabricates units.
4. **What if a lost sample is later found?**
   - Submit a `loss_recovery` disposition for independent approval; the unit returns to `available` while preserving the original loss event and audit trail.
5. **Can an already-open public confirmation page still submit after revocation?**
   - No. Revocation immediately persists `revoked_at`, causing subsequent GET or POST calls to fail with `409 GRANT_REVOKED`.

## Recovery & Deduplication
- After backup restoration, every unit's custody state can be reconstructed directly from append-only `custody_events` and verified against `getSampleMetrics`. Overdue loan reminders use deterministic `dedupe_key` entries in `outbox` so server restarts never generate duplicate follow-up tasks.

## Prohibited Actions
- **Never** relabel a unit code to erase prior custody history, and never allow AI to revoke grants, approve disposals, or adjust counts.
