# Changelog

## 0.2.0

- **Alert Storm Prevention & Quiet Hours**: Added per-rule fingerprint deduplication window (`dedup_window_sec`, `dedup_key_template`) with automatic suppression counting and next-cycle summary annotation, plus configurable quiet hours (`quiet_hours_start`–`quiet_hours_end`, supporting overnight & daytime ranges) with optional critical/error bypass.
- **Action C — Outbound HTTP Webhook Forwarding**: Routing rules now support forwarding events to external HTTP/HTTPS endpoints (`POST` / `PUT`) with SSRF protection, custom sanitized headers, JSON body templates, configurable timeout (1–15s), and exponential backoff retries (0–3x on network errors, 429, and 5xx).
- **Observability & Replay**: Added `aggregated` and `suppressed` delivery statuses with filter pills and full details in the delivery drawer; manual replay bypasses quiet hours and dedup windows.
- **Deep-Link Fix**: Clean up `tab` and `deliveryId` query params after consuming `.open-micro-app` deep links (preserving `theme` and `lang`) to prevent reopening old drawers on refresh.

## 0.1.0

- Initial release of Webhook & DevOps Hub (`webhook-hub`).
