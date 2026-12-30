# Polls

A fast, lightweight team polling and meeting scheduling workspace built for everyday coordination, quick decisions, non-voter reminders, and structured reporting.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Polls Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **4 Poll & Scheduling Modes**
  - **Schedule Matrix**: Pick multiple candidate dates and time slots. Participants mark each slot as **Yes / Maybe / No**, with automatic weighted scoring, best-slot recommendation, and final slot confirmation.
  - **Single, Multiple & Ranked (Borda Count)**: Run single-choice polls, multi-choice polls with min/max limits, or Borda-scored ranked preference polls.
- **Templates & Periodic Reuse**
  - 5 built-in high-frequency business templates (Weekly Schedule Matrix, Team Dinner Picker, Offsite Ranked Vote, Anonymous Satisfaction Survey, Tech Talk Topics) plus persistent custom templates.
  - One-click **Reuse Poll** automatically shifts expired schedule dates and deadlines forward to the next cycle.
- **Target Participation, Reminders, Cross-Tab & CSV Export**
  - Select target participants to track completion progress and remind pending members via copied reminder text, direct chat messages, or group chat pushes (anonymous mode never links voters to choices).
  - View **Department × Option** cross-tab heatmaps (with minimum-sample anonymity protection) and export Excel-ready **UTF-8 BOM CSV** reports.
- **Confirmed `.ics` Calendar Invite & Group Announcements**
  - Export a standard RFC 5545 `.ics` calendar file once a meeting slot is locked (compatible with macOS Calendar, Outlook, and Google Calendar).
  - Push structured poll invitation cards or final result announcement cards directly to group chats.
- **Live Option Additions, Vote Lock & Public Embedding**
  - Toggle **Allow participants to add options** (auto-deduped with author attribution) and **Allow vote changes before close**.
  - Public share links with QR codes, anti-duplicate guest fingerprinting, and `?embed=1&hideHeader=1&theme=&lang=` iframe embedding with `ResizeObserver` auto-height sync.
