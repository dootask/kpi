# Changelog

## 0.1.0

- Initial release of Polls & Scheduling (`polls`).
- Four poll types: multi-date availability schedule matrix (weighted scoring, best-slot recommendation, final slot confirmation), single choice, multiple choice (min/max bounds), and ranked choice (Borda count).
- Five built-in high-frequency business templates, persistent custom templates, and one-click poll reuse with smart next-cycle date shifting.
- Target participant tracking, Voted / Pending breakdown, one-click non-voter reminders (copied text, direct chat, or group chat), department × option cross-tab heatmap (with anonymous minimum-sample protection), and Excel-ready UTF-8 BOM CSV export.
- Confirmed schedule RFC 5545 `.ics` calendar export and one-click group chat invitation / final result announcement cards.
- Participant live option additions (`allowAddOption` with auto-dedup & attribution), vote change locking (`allowChangeVote`), strict server-side anonymous voting protection, configurable result visibility (`always`, `after_vote`, `after_close`), public share links with QR codes, and `?embed=1` iframe embedding with `ResizeObserver` height sync.
