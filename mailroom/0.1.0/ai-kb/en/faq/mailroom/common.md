---
id: mailroom.faq.common
title: Mailroom Frequently Asked Questions
type: faq
feature: mailroom
scope: end-user
locale: en
aliases:
  - duplicate recipient names
  - revoked pickup code behavior
  - mispickup dispute handling
  - overdue carrier return receipt
related_tools: [listMyParcels, listOverdueParcels, getShelfLoad]
related_pages: [application]
last_verified: "0.1.0"
---

# Frequently Asked Questions

### Q1: How are duplicate recipient names disambiguated safely?
Search suggestions display only department and 4-digit phone tail—never full phone numbers. If the label lacks identifying info, intake without a recipient so it enters the **Unclaimed** queue for later verification and reassignment.

### Q2: Can an old pickup or proxy code still be used after reassignment or revocation?
**No.** Reassigning the recipient, revoking a proxy grant, rotating the personal code, or voiding a batch immediately invalidates old codes (returning HTTP 410).

### Q3: How are partial mispickups resolved without losing audit history?
Open a **Mispickup Dispute** on the parcel—this automatically freezes attached photos against retention cleanup and allows creating a follow-up workspace task. Once the physical item is returned, a **Site Supervisor** executes **Witness Return**, restoring the unit to `stored`, issuing a fresh pickup code, and preserving the full immutable custody timeline.

### Q4: What is required to return an overdue parcel to the carrier?
Overdue parcels trigger merged 24h/72h reminders (cold-chain prioritized). Returning to carrier requires entering the **carrier receipt number**, which permanently closes the parcel and invalidates pickup codes.
