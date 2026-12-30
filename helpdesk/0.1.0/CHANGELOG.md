# 0.1.0

- Initial release of Helpdesk / Ticketing plugin for DooTask (protocol v2, `@dootask/tools` 3.x).
- Added internal tickets workbench with multi-view filters, status/priority/queue filters, responsive table/card layout, and quick ticket creation modal with draft persistence.
- Added ticket detail drawer/view with dual-track timeline (public replies vs. amber internal notes), canned responses, image/file attachments via 60s short download links, native `addTask` conversion, and `openUserCard`.
- Added no-login public self-service portal (`/apps/helpdesk/portal`) and ticket tracker (`/apps/helpdesk/track/<token>`) with CSAT 1–5 star ratings and strict internal-note isolation.
- Added configurable SLA policies, Nitro `scheduledTasks` SLA warning/breach bot alerts, real-time `setAppBadge` pending counts, analytics dashboard with CSV export, OpenAPI (`doo app call`), and AI knowledge base.
