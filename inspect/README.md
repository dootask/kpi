# QR Inspection & Maintenance

Paper checklists get filled out at desks, and broken gear gets forgotten in chat threads. Print a unique QR sticker for every machine or site point so field staff scan on their phone, snap watermarked proof on the spot, and trigger repair tickets the moment something fails.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="QR Inspection & Maintenance Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Per-Asset QR Codes & A4 Label Sheets**: Register equipment and site locations, then select items to print ready-to-cut A4 sheets (6 or 9 stickers per page).
- **Login-Free Scanning with Privacy Boundaries**: External contractors and field staff can scan via mobile browser or WeChat without a workspace account. The public scan page only shows the checklist—never internal assignees, alert groups, or past tickets.
- **Anti-Cheating Guardrails**: Enable 6-digit verification codes, duplicate-scan cooldowns, and camera-only capture so inspectors cannot upload old gallery photos. Every photo is automatically stamped in the corner with the asset name, ID, timestamp, and inspector name.
- **Smart Checklists & Reading Deltas**: Mix pass/fail items, numeric ranges, checkboxes, and notes. Numeric readings flag out-of-range values automatically and show the change since the last check; clean rounds finish in seconds with "Mark All Normal."
- **Instant Defect Tickets & Side-by-Side Verification**: Any failed check or out-of-range reading opens an issue and alerts your group, tracking status from Open to In Progress, Pending Review, and Verified. Create a linked repair task in one click and compare before-and-after stamped photos side by side.
- **Overdue Alerts & Audit Exports**: Set daily, weekly, or monthly schedules with automatic overdue reminders, live badge counts for open issues and missed rounds, and dual-sheet Excel exports for audits.

## Ideal For

- Facilities & Admin: monthly fire extinguisher checks, daily server/electrical room rounds, and safety walks
- Factories & Labs: machine spot checks, gauge readings, and preventive maintenance logs
- Retail & Warehouses: store opening/closing inspections and cold-chain temperature rounds

## Quick Start

1. Open **Inspect** from your workspace App Center and head to **Templates & Settings** to pick a built-in checklist (server room, fire safety, store round) or define your own items and numeric limits.
2. In **Points**, add your equipment or locations, assign a template and cycle, then select them and click **Print A4 Labels** to stick codes on site.
3. Field staff scan labels on site to submit checklists and stamped photos; failed checks appear in **Issues**, where you can create repair tasks and verify fixes with after-photos.

<!-- github-only-start -->
---

## About DooTask

This plugin is built for **[DooTask](https://github.com/kuaifan/dootask)**, an open-source project collaboration and team messaging platform. Install it with one click from the DooTask App Store.

- Main Repository: [https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- Website: [https://www.dootask.com](https://www.dootask.com)
<!-- github-only-end -->
