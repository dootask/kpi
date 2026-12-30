---
id: newsletter-concept-consent-suppression
locale: en
feature: consent-and-suppression
related_tools:
  - listSubscribers
last_verified: "2026-12-29"
---

# Consent Generations & Workspace-Level Suppression

## Role Prerequisites
Intended for list administrators, marketing editors, campaign reviewers, and operations staff to maintain clear boundaries between opt-in marketing newsletters and transactional notifications.

## Core Concepts
1. **Marketing vs. Transactional Separation**: This workspace only dispatches opt-in newsletters and digests; it never uses host transactional mail channels and never converts CRM contacts into subscribers automatically.
2. **Consent Generations (`consent_generation`)**: Each fresh double opt-in request increments the consent generation. Tokens from older generations cannot activate a newer generation, and CSV imports never elevate consent generations.
3. **Workspace-Level Suppression Precedence**: Unsubscribe, hard bounce (`hard_bounce`), and complaint (`complaint`) suppression entries apply workspace-wide and override all list memberships and preferences.
4. **Frozen Email Normalization**: Only the domain part is lowercased; the local-part is preserved verbatim without stripping dots or `+tag` aliases.

## Steps & Example
- Query current subscribers (emails masked by default with consent status and generation): call `listSubscribers`, e.g., `status=active`.
- Expected output: masked emails (such as `ch***@qingshan.invalid`), consent generations, and active suppression reasons.

## Failure Recovery
- Previously unsubscribed readers who wish to re-subscribe must submit the public subscription form and complete a new double opt-in confirmation (`POST /public/confirm`).
- Addresses suppressed due to `hard_bounce` or `complaint` cannot self-clear via re-subscription and require independent administrator review.

## Prohibited Actions & Redacted Counter-Example
- **Never** bulk-email CRM contact lists or spreadsheets lacking verifiable consent proof.
- **Counter-example**: `{"email": "chenchen@company.com"}` — never output unmasked real personal emails in AI responses or logs; always use masked addresses or `.invalid` examples.
