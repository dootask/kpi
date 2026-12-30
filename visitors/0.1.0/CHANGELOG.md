# Changelog

## 0.1.0

- Initial release of Visitors Management (`visitors`).
- Staff visitor invitations with cryptographically generated 8-character pass codes and QR passes, plus dual-tab Share & Embed modal.
- Unauthenticated public visitor self-registration page (`/apps/visitors/public/register`) and public digital pass page (`/apps/visitors/public/pass/:token`) with full `iframe` embedding (`?embed=1`, `?hideHeader=1`, `?theme=light|dark`, `?lang=zh|en`, and automatic `postMessage` height sync).
- Front-desk QR verification workbench with camera scanning, pass code/phone lookup, inline NDA signing, and one-click check-in/check-out.
- Handwritten HTML5 Canvas NDA signing and archival with configurable agreement text.
- Real-time host arrival notifications upon visitor check-in (with service token fallback).
- Frequent visitor directory for one-click autofill and three-stage blacklist interception (invite, public booking, check-in) with audit logs.
- Visitor ledger KPIs, status/source/date filtering, and CSV/Excel export.
