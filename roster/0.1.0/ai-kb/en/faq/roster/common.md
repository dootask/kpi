---
id: roster.faq.common.en
title: Roster Frequently Asked Questions
type: faq
feature: roster
scope: end-user
locale: en
aliases:
  - Can regular employees view other salaries or ID numbers
  - Do self-service profile updates overwrite immediately
  - How does duplicate handling work in batch import
related_tools: []
related_pages: [application]
last_verified: "0.1.0"
---

# Frequently Asked Questions

## Q1: Can regular employees view other employees' profiles or sensitive fields?
No. Regular members only see their own linked profile with masked ID/phone numbers and hidden internal salary/notes, while still being able to submit self-service update requests for HR review.

## Q2: Do employee self-service updates take effect immediately?
No. Requests enter the HR review queue where HR inspects side-by-side field diffs and clicks **Approve & Apply** to write changes back to the official profile, or **Reject** to keep existing data intact.

## Q3: How are duplicates handled during Excel/CSV batch import?
Duplicates are matched by employee number or phone number. HR can choose **Skip duplicates** or **Overwrite existing profiles** (merging non-empty values and custom fields).

## Q4: Are contract, probation, credential alerts and group wishes deduplicated?
Yes. Both periodic background scans and manual scans deduplicate per alert tier and per daily birthday/anniversary event, recording every notification in the delivery log.
