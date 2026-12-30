---
id: queue-entry.menu-map
title: Queue Desk Navigation Map
type: menu-map
feature: queue
scope: end-user
locale: en
aliases:
  - where to open queue desk
  - queue desk navigation tabs
related_tools: [getDashboard, getQueueLoad, getWindowStats, getDaySummary]
related_pages: [application]
last_verified: "0.1.0"
---

# Queue Desk Navigation Map

- **Entry**: App Center -> Queue Desk (`/apps/queue/`)
- **Primary Tabs**:
  1. **Window Desk**: Counter operator workbench with active ticket card, Call Next / Recall / Start Serving / Complete / Missed / Transfer / Pause controls, proxy ticketing, backlog escalation, and focused keyboard shortcuts.
  2. **Queue Board**: Filterable and sortable ticket list with saved views, priority adjustment, no-show recall/requeue, cross-queue transfer, 58/80mm receipt printing, and CSV export.
  3. **Sites & Screens**: Site configuration, template cloning, queue and window management, CSV import/export, and revocable QR/embed grants for kiosks and lobby screens.
  4. **Reports**: Median & P90 wait times, service durations, no-show rate, queue and hourly breakdowns, shift CSV export, end-of-day handover, and audit log.
- **External / Embeddable Pages**:
  - Kiosk / Wall QR: `/apps/queue/kiosk/{token}`
  - Customer Mobile Pass: `/apps/queue/ticket/{ticketToken}`
  - Read-only Lobby Display: `/apps/queue/screen/{token}`
