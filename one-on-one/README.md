# One-on-One

A private 1-on-1 coaching and alignment workspace for managers and team members, built around strict two-party privacy isolation, structured recurring agendas, pre-meeting async check-ins, automatic action-item rollover, author-only private notes, mood & workload pulse tracking, manager direct-report team health alerts, cross-session full-text search, and annual/stage growth review reports.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="One-on-One Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Strict Two-Party Privacy Isolation**: Every 1-on-1 pair is exclusively accessible to its designated manager and member. Any third party—including system administrators—receives `403 Forbidden` when attempting to read or modify another pair's sessions, agendas, check-ins, action items, review reports, or growth records.
- **Cross-Session Full-Text Search**: Click **Search** in the top bar (or press `/` outside inputs) to instantly search across all accessible 1-on-1 pairs and sessions covering agenda topics, shared notes, session summaries, action items, growth logs, and your own author-only private notes, with keyword highlighting and one-click jump to the exact session.
- **Annual / Stage Growth Review Report Export**: Generate a privacy-safe review report for any pair over a preset (Last Quarter / 6 Months / Year / All Time) or custom date range—summarizing session counts, action completion rate, mood & workload trends, categorized growth milestones, and core session takeaways (strictly excluding private notes). Supports one-click Markdown copy and A4 PDF printing.
- **Manager Direct-Report Team Health Overview**: Automatically aggregates active direct reports (`manager_id == current user`) without exposing private notes or other teams—highlighting >3 weeks overdue 1-on-1s, consecutive heavy/overloaded workload, low or declining mood, and rolled-over action backlogs, with one-click session launch or care reminders.
- **Pre-Meeting Async Check-in**: Configure 3 quick pre-meeting questions per session (customizable by the manager with one-click check-in nudges). Submitting responses idempotently syncs non-empty answers into collaborative agenda topics and the session summary without duplication.
- **Single-Session Markdown Minutes & Cross-Pair Action Filters**: Copy structured single-session Markdown minutes (strictly excluding private notes) in one click, and filter global action items across All / Assigned to Me / Partner / Rolled-Over / Overdue.
- **Recurring Pairs, Templates, Private Notes & Pulse Trends**: Configure weekly, biweekly, or monthly cadences with 4 built-in + custom templates, automatic open action-item rollover, workspace task linkage, author-only private notes, 1–5 mood/workload trends, and categorized growth timelines.
