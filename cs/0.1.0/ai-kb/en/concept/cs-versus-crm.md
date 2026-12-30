---
id: cs-concept-cs-versus-crm
locale: en
feature: customer-portfolio
related_tools:
  - getCsCustomer
  - listCsCustomers
last_verified: 2026-12-29
---

# Boundaries Between Customer Success, Pre-Sale CRM, and Contracts

## Target Roles
- Customer Success Manager (CSM), CS Lead, Delivery Reviewer, Authorized Read-Only Member.

## Core Distinctions
1. **Post-Sale Starting Point**: This workspace manages customers only after service activation or contract execution. It does not track pre-sale leads, opportunity stages, or sales forecasts.
2. **Reference Amount Is Not Recognized Revenue**: `reference_amount_minor` on a service instance is used solely for renewal prioritization and currency-grouped portfolio rollups, never as accounting revenue or signed contract value.
3. **Positive Renewal Intent Is Not Renewed**: Recording a `positive` follow-up intent does not count toward verified renewals. A renewal cycle transitions to `renewed` only with a verified formal contract reference or independent dual-person confirmation.
4. **Red Health Is a Risk Signal, Not Auto-Churn**: Falling below score 60 triggers risk signals and recovery workflows, never automatic `churned` status.

## Query Example
- Input: Call `getCsCustomer` with an authorized customer ID (for example `cust_jinhe`).
- Expected: Returns account profile, service instances, latest health snapshot, and contacts (phone/email and reference amount are masked unless caller holds sensitive column permission).

## Failure Recovery
- A `404` response means the account either does not exist or is outside the caller's scope. Do not probe other IDs; verify assignment with a CS Lead.

## Forbidden Actions & Sanitized Counterexample
- Never import unconverted pre-sale prospects as active service customers.
- Never allow AI or unauthorized users to read or expose unmasked contact phone numbers (sanitized example: `138****6210`).
