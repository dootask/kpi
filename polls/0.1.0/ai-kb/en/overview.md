# Polls & Scheduling Guide

## Overview

**Polls** covers everyday team scheduling, quick group decisions, non-voter reminders, and reporting:

1. **Four Poll & Scheduling Modes**:
   - **Schedule Matrix (`schedule`)**: Multi-date × time-slot grid (`Yes +2`, `Maybe +1`, `No 0`), auto-recommending the best slot with organizer confirmation.
   - **Single Choice (`single`)**: Pick one option with live progress bars.
   - **Multiple Choice (`multiple`)**: Configurable min/max choice bounds.
   - **Ranked Choice (`ranked`)**: **Borda count** scoring with first-choice counts and average ranks.
2. **Templates & One-Click Periodic Reuse**:
   - 5 built-in high-frequency templates (Weekly Schedule Matrix, Team Dinner Picker, Offsite Ranked Vote, Anonymous Satisfaction Survey, Tech Talk Topics) ready to apply from the creation drawer.
   - Reuse any historical poll in one click (automatically shifting expired schedule dates and deadlines forward to the next weekly cycle) or save any poll as a reusable custom template.
3. **Target Participation, Non-Voter Reminders & Department Cross-Tab**:
   - Select target participants from the directory to track live completion rates and Voted / Pending lists. Remind non-voters via one-click copied reminder text, direct chat alerts, or group chat pushes.
   - Inspect **Department × Option** cross-tab heatmaps (with automatic minimum-sample anonymity protection for departments with `< 2` voters when anonymous) and export **UTF-8 BOM CSV** reports ready for Excel.
4. **Confirmed `.ics` Calendar Invite & Result Announcements**:
   - Once a schedule slot is confirmed, download a standard RFC 5545 `.ics` calendar invite compatible with macOS Calendar, Outlook, and Google Calendar.
   - Announce final confirmed slots or top-voted / Borda winners straight to group chats in one click.
5. **Flexible Governance & Public Embedding**:
   - Toggle **Allow participants to add options** (auto-deduped with author attribution on single/multiple polls) and **Allow vote changes before deadline**.
   - Strict server-side anonymization, 3-tier result visibility (`always`, `after_vote`, `after_close`), public QR/link voting with anti-duplicate fingerprinting, and `?embed=1&hideHeader=1&theme=&lang=` iframe embedding (`dootask:polls:resize`).
