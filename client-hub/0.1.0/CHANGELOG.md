# Changelog

## 0.1.0

- Initial release of Client Hub with complete client delivery workflow.
- **Project Delivery Template Library**: Added 4 built-in industry templates (Software/System Delivery, Brand & Website Design, Management Consulting, Large Event Execution), custom template management (preview, create, edit, delete), "Save Project as Template", and one-click template quick-start in the new project drawer that batch-creates milestones and client checklists.
- **Client Action Checklist & Login-Free File Collection**: Added client material requests (`file_upload` / `confirm_only`) with drag-and-drop login-free upload in the public portal, strict file extension/size validation, automatic timeline sync and owner notifications, plus internal verification ("Verify & Accept") and revision requests ("Request Revision" with reason).
- **A4 PDF Printing**: Added professional borderless A4 print previews and PDF export (`window.print()` with dedicated `@media print` styling) for individual Milestone Acceptance Certificates and complete Project Delivery Closing Reports.
- **Portal Visit Read Receipts & Internal Task Handoff**: Added `portal_visits` tracking and `lastClientVisitAt` display across project cards, tables, and Security & Audit logs; added one-click conversion from milestones and client requests into internal workspace tasks.
- **Core Portal Capabilities**: KPI overview, card/table switching, organization owner selection, salted SHA-256 passcode protection, expiry & token reset, handwritten/typed online milestone sign-off, shared deliverable packages with download audits, client/internal update visibility isolation, two-way comments, and transparent `?embed=1` iframe embedding.
