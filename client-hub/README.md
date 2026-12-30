# Client Hub

**Client Hub** provides agency, design, consulting, and delivery teams with dedicated, login-free encrypted client portals for every project. Keep clients aligned on milestones, client material collection, deliverable packages, progress updates, online sign-off, and A4 PDF certificates without giving them access to your internal workspace.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Client Hub Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **Project Delivery Template Library**: Launch standardized client portals in seconds with 4 built-in industry presets (**Software/System Delivery**, **Brand & Website Design**, **Management Consulting**, **Large Event Execution**) plus custom templates. Preview, create, edit, and delete custom templates, save any existing project as a template, and auto-generate preset milestones and client material checklists upon project creation.
- **Client Action Checklist & Login-Free File Collection**: Define required client files or confirmation items with due dates. Clients drag and drop files directly in the login-free portal (validated by extension and size), triggering timeline updates and owner notifications. Delivery teams inspect, download, verify & accept, or request revisions with reasons in real time.
- **Milestone Acceptance Certificates & Project Closing Reports (A4 PDF)**: Generate borderless A4 print previews and PDF exports for individual approved milestones (Acceptance Certificate) or entire projects (Delivery Closing Report), complete with party info, overall progress, handwritten/typed signatures, deliverable download summaries, client handover checklists, and dual-party sign-off areas.
- **Portal Visit Read Receipts & One-Click Internal Task Conversion**: Track every client portal visit with visitor info, IP, and timestamp (`lastClientVisitAt` and visit log) plus pending-review badges on cards and detail drawers. Convert any milestone or client request into an internal workspace task with one click.
- **Secure Login-Free Access Control**: Each project receives an independent token URL (`/apps/client-hub/p/:token`) with optional passcode protection (salted SHA-256 constant-time verification), expiration dates, instant enable/disable switches, and one-click token regeneration.
- **Milestones, Deliverables, Updates & Website Embedding**: Online handwritten/typed milestone sign-off, grouped deliverable packages with full download auditing, client-visible vs. internal-only updates, two-way threaded messaging, and dual-tab QR/link sharing with transparent `?embed=1` iframe embedding and auto-resizing.
