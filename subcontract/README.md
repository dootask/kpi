# Subcontract Collaboration

Subcontract Collaboration is a manufacturing outsourcing workspace built for planners, receiving clerks, quality engineers, and external vendor contacts.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Subcontract Collaboration Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Order Lifecycle & Revision Control**: Manage subcontract tasks from draft and RFQ invitation through vendor confirmation, frozen snapshots, execution, receiving, and closure. Drawing revisions after confirmation require a formal change request and vendor re-confirmation before shipping can proceed.
- **Carton-Level Shipping & Quantity Conservation**: Track multi-box deliveries with box numbers, lot numbers, production dates, and tracking numbers. Box uniqueness locks prevent duplicate receiving entries while strictly preserving `ordered = shipped + remaining` and `shipped = ok + ng + short + pending`. Original shipped quantities are never silently altered.
- **Receiving Exceptions & Quality Dispositions**: Route shortages, overages, mixed lots, and packaging damage into structured exceptions. Quality engineers issue rework, reship, concession, or return instructions with rectification deadlines, while vendors view only their own issues.
- **Restricted Vendor Portal & Watermarked Drawings**: Issue time-limited external collaboration links stored strictly as SHA-256 digests. Expired or revoked links return a uniform not-found response, and controlled technical drawings enforce watermark protection.
- **Closed-Order Supplier Scorecards**: Measure on-time delivery, pass rate, shortage rate, and average response time strictly over closed subcontract orders so open jobs never dilute supplier metrics.
