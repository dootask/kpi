---
id: newsletter-howto-build-and-test
locale: en
feature: campaign-authoring
related_tools:
  - createNewsletterDraft
  - previewNewsletter
last_verified: "2026-12-29"
---

# Authoring Dual-Format Campaigns, Variable Fallbacks & EML Preview

## Role Prerequisites
Marketing editors (and assisting AI agents) may draft campaigns and run previews. Submitting for review, sending test emails, and scheduling require human authorization in the UI.

## Steps
1. Call `createNewsletterDraft` with sanitized HTML, plain text body, and whitelisted variable fallbacks such as `Hello, {{name|Friend}}`.
2. Call `previewNewsletter` to verify:
   - Empty `sample_name` falls back cleanly to the default value (`Friend`);
   - Forbidden `<script>`, `<form>`, and `on*` event attributes are stripped;
   - `{{unsubscribe_url}}` presence and sender identity readiness checks.
3. Without an external SMTP server configured, export standard `.eml` files or inspect the Local Simulated Inbox (EML exports never increment real relay submission counts).

## Sample Input
```json
{
  "code": "NL-2027-002",
  "title": "Summer Brand Review",
  "subject": "Hello, {{name|Friend}} | Design Weekly",
  "html": "<h2>Hello, {{name|Friend}}</h2><p>Welcome to this issue. <a href=\"{{unsubscribe_url}}\">Unsubscribe</a></p>",
  "text": "Hello, {{name|Friend}}\nUnsubscribe: {{unsubscribe_url}}"
}
```

## Expected Result
- Draft created with tracking pixels/links disabled by default.
- Preview returns rendered HTML, plain text, sanitization warnings, and eligible segment counts.

## Failure Recovery
- Editing a non-draft campaign directly returns HTTP 409; pass `create_new_version: true` to branch a new draft version for fresh independent review.

## Prohibited Actions & Redacted Counter-Example
- **Never** embed scripts, forms, or undisclosed tracking pixels in campaign HTML.
- **Counter-example**: `{"subject": "Private offer for +1-555-0100"}` — never hardcode personal phone numbers or private identifiers into shared templates.
