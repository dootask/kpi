# One-on-One Workspace Overview

One-on-One is a private coaching and recurring check-in workspace designed for managers and direct reports.

## Core Design Principles & Capabilities

1. **Strict Two-Party Privacy**: Every 1-on-1 pair is accessible only to its manager and member. Any third party—including system administrators—receives `403 Forbidden` when accessing another pair's sessions, check-ins, agendas, action items, review reports, Markdown exports, or growth records.
2. **Cross-Session Full-Text Search**: Real-time search across all accessible pairs and sessions covering agendas, shared summaries, action items, growth logs, and your own author-only private notes, with keyword highlighting and one-click jump to the target session.
3. **Annual / Stage Growth Review Reports**: Generate structured review reports over preset or custom date ranges summarizing session counts, action completion rates, mood/workload distributions, categorized growth milestones, and core session highlights (strictly excluding private notes), with one-click Markdown copy and A4 PDF printing.
4. **Manager Direct-Report Team Health**: Strictly aggregates active direct reports (`manager_id == current user`), flagging >3 weeks overdue 1-on-1s, consecutive heavy/overloaded workload, low/declining mood, and rolled-over action backlogs without exposing other teams or private notes.
5. **Pre-Meeting Async Check-in**: 3 customizable pre-meeting questions per session with one-click check-in nudges; submitting answers idempotently syncs non-empty responses into collaborative agendas and the session summary without duplicates.
6. **Single-Session Markdown Export & Action Tracking**: One-click clean Markdown minutes export (excluding private notes), automatic open action-item rollover, workspace task linkage, and multi-dimensional global action filters (All / Mine / Partner / Rolled-Over / Overdue).
7. **Author-Only Private Notes**: Isolated personal scratchpad strictly scoped to the signed-in author—invisible to counterparts and system administrators alike.
