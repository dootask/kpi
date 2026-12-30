# Visitors

End-to-end visitor management for offices, campuses, and reception desks — covering staff invitations, group companions, temporary visitor parking, QR passes, badge printing, unauthenticated public booking, lobby tablet Kiosk self-registration, front-desk QR check-in/check-out, handwritten NDA signing, real-time arrival & overstay alerts, frequent visitors, blacklist enforcement, and visitor analytics.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Visitors Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Group / Multi-Companion Invitations & Temporary Parking**: Add multiple accompanying guests manually or via batch line paste (`Name,Phone,IDLast4`), screen every companion against blacklist rules, and support whole-group or member-by-member check-in. Manage temporary visitor parking spots (e.g., `B1-访客01` ~ `B1-访客08`) with conflict prevention and automatic release on check-out.
- **One-Click Visitor Badge Printing & Overstay Alerts**: Preview and print visitor badges in **Thermal Label (60×40mm / 80×50mm)** or **A4 4-Up Batch** layout (ideal for group visits) with dedicated `@media print` styling. Configure max stay hours or daily cutoff time for periodic & manual overstay checks with idempotent notifications to hosts and reception staff, plus pinned overstay warning banners with one-click check-out.
- **Lobby Tablet Kiosk Mode (`/apps/visitors/public/kiosk`)**: Login-free, touch-optimized 3-step self-registration wizard (`?theme=light|dark&lang=zh|en`) supporting group companions, license plate entry, searchable host cards, handwritten NDA signing, immediate QR pass issuance (or approval queue), blacklist blocking, and a 10-second auto-reset countdown.
- **Visitor Analytics Dashboard**: Visual 14-day daily visit trend chart, Top 5 frequent visiting organizations, NDA sign rate, average stay duration & overstay rate, registration channel breakdown, and live temporary parking occupancy board.
- **Public Self-Registration & Website Embed**: Share a login-free booking link/QR or embed cleanly via `<iframe>` (`?embed=1`, `?hideHeader=1`, `?theme=light|dark`, `?lang=zh|en`, automatic height sync).
- **Front-Desk QR Verification & Handwritten NDA**: Scan QR passes via device camera or look up by pass code, phone, companion name, or license plate; collect HTML5 Canvas handwritten NDA signatures and archive permanently; automatically notify hosts upon arrival.
- **Frequent Visitors, Blacklist Protection & Export**: Reuse frequent visitor profiles in one click; enforce blacklist rules across invitations, public bookings, lobby Kiosk, and front-desk check-in with audit logs; export filtered ledgers to CSV / Excel.
