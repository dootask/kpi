---
id: esign-rules.faq
title: E-Sign FAQ, Recovery, and Security Boundaries
type: faq
feature: esign
scope: end-user
locale: en
aliases:
  - Can later signers sign after a decline
  - Why did finalization fail due to signing key
  - Do external links expire immediately after void
related_tools: [getSigningProgress, verifyPublicDocument]
related_pages: [application]
prerequisites: []
negative: []
last_verified: "0.1.0"
---

# E-Sign FAQ and Recovery

## Can subsequent signers continue after someone declines?
No. When any active signer declines, the envelope immediately transitions to `declined`, all remaining signers are voided, and later steps are permanently blocked. Create a new envelope if revisions are required.

## Why was finalization rejected with a signing key error?
If no active, enabled organization Ed25519 key is configured, finalization strictly fails rather than falsely marking the envelope complete. Enable or rotate a key in **Seals & Keys** and retry finalization.

## What happens to external invite links when an envelope is voided?
All pending external invite tokens are revoked immediately and return HTTP 410 Gone.

## AI Assistant Boundaries
AI assistants may only list envelopes, check progress, validate templates, create unsubmitted drafts, and check public verification results. AI cannot access raw signature images, external signing tokens, or perform signing/voiding actions.
