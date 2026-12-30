# Queue Desk

An on-site queueing and counter calling workspace designed for service halls, reception desks, clinics, and support counters.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Queue Desk Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Highlights

- **Multi-Site & Business Rules**: Configure service sites, IANA timezones, business hours, lunch breaks, holidays, queue prefixes, stop-issuance cutoffs, waiting caps, and clone site templates or bulk import queues/windows via CSV.
- **Anonymous Ticketing & Mobile Waiting**: Issue tickets from wall QR codes, kiosk terminals, or front-desk proxy issuance without mandatory phone numbers. Duplicate requests safely return the existing active ticket. Supports 58mm/80mm thermal receipt printing and live mobile ticket tracking.
- **Fair Counter Calling**: Atomic counter claim prevents double-calling across concurrent windows. Enforces configurable 3:1 priority interleaving with anti-starvation and long-wait boost, recall, no-show grace recovery, cross-window/cross-queue transfer with full lineage, and window pause/resume.
- **Live Lobby Display & Voice Synthesis**: Read-only display screen authorization by site/zone with monotonic SSE event streaming, automatic snapshot catch-up without replaying old announcements, polling fallback, and local browser SpeechSynthesis + chime playback.
- **Shift Reports & Handover**: Median and P90 wait time, service duration, no-show rate by queue and hour slot, UTF-8 BOM CSV export, and end-of-day handover tracking.
