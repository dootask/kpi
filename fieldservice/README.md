# Field Service

End-to-end field service dispatch, on-site execution, material conservation, customer sign-off, and SLA monitoring workbench for installation, inspection, repair, and follow-up teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Field Service Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Skill-Based Dispatch & Reassignment**: Create service orders from templates with customer, site, equipment, SLA window, required skills, authorized materials, and safety prerequisites. Every task enforces a single active primary technician; reassignment records reasons and notifies both outgoing and incoming technicians.
- **Mobile Schedule & Trust-Scored Check-In**: Record departure, arrival, and completion with UTC storage, timezone display, GPS accuracy, and manual-entry reasons. When GPS is unavailable, technicians can check in using photo or customer OTP fallback with explicit low-trust tagging.
- **Checklists & Conserved Materials**: Capture instrument readings, fault codes, before/after comparison photos, and extra-work recommendations. Material quantities strictly enforce `authorized + approved_extra = used + returned + remaining`; excess consumption automatically enters a pending approval draft.
- **Customer Sign-Off, Revisit & Immutable PDF Reports**: Collect on-device signature or one-time passcode confirmation bound to the exact report version. Customer rejection records the reason, transitions to `revisit_required`, and spawns a follow-up task. Corrections after finalization always issue a new report revision (`v2`, `v3`, …).
- **Offline Queue & SLA Escalation Dashboard**: Replay weak-network offline events in strict device-sequence order with deduplication; monitor first-response, on-site arrival, resolution, repeat-visit, and first-time-fix metrics with automatic escalation and mute controls.
