# Events

An all-in-one event registration, multi-tier ticketing, breakout session, automatic waitlist, electronic QR pass, attendance certificate, live welcome wall, and on-site lucky draw workspace for team building, salons, training sessions, seminars, and customer launches.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Events Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Multi-Ticket Tiers, Breakout Sessions & Companion Registration**: Configure ticket tiers with independent seat caps, price labels, perks, accent colors, and on-sale toggles, plus agenda sessions with time slots, rooms, speakers, and seat limits. Support internal one-click and login-free public registration (`/apps/events/p/:slug`) with up to 4 companions per submission, shared group codes, and independent per-tier FIFO waitlist auto-promotion.
- **Attendee Self-Service Ticket Lookup & Cancel**: Guests retrieve all personal and companion e-tickets by phone or email directly on the public event page, jump to their QR pass or certificate, or self-cancel to immediately promote the next waitlisted attendee.
- **Pre-Event Group Reminders**: Bind an organization chat group and set reminder lead hours for automatic background dispatch (deduplicated via `reminded_at`), or trigger reminders manually from the event detail drawer with full send history logs.
- **Electronic QR Tickets, Attendance Certificates & Satisfaction Surveys**: Every approved attendee receives a unique QR pass (`/apps/events/ticket/:code`). Checked-in attendees automatically unlock `/apps/events/certificate/:ticketCode` with landscape/portrait modes, Canvas PNG export, and A4 PDF print, alongside 1–5 star satisfaction ratings and real-time analytics.
- **Live Check-in Welcome Wall & On-Site Lucky Draw**: Project `/apps/events/wall/:slug` on venue screens for oversized check-in counters, scannable registration QR codes, and 3-second incremental guest welcome cards. Launch the built-in Lucky Draw tool from the wall or check-in desk with pool filtering, anti-duplicate protection, rolling name animation, persistent draw history, and CSV export.
- **Enhanced Export & Transparent Website Embed**: Export complete attendee rosters (including ticket tier, sessions, group code, check-in operator, and satisfaction score) in UTF-8 BOM CSV or multi-sheet Excel `.xls`, and embed registration forms via transparent `?embed=1` iframes with automatic height synchronization.
