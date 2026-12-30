# FAQ & AI Safety Boundaries (Vendor & Internal Guide)

## Vendor Contact Quick FAQ
- **Why is carton dispatch blocked?**
  Check whether the order is confirmed and free of any **Pending Drawing Reconfirm** warning. After a drawing change request is issued, shipping stays locked until you re-confirm the new revision.
- **Why does my portal link say "Object not found or access link has expired"?**
  Restricted links are time-limited and revocable. Expired, revoked, and invalid tokens all return the same uniform not-found message. Ask the planner for a fresh link.
- **Which quality records can I view?**
  Vendor contacts and portal links only show nonconformance items, dispositions, and rectification deadlines belonging to their own authorized orders.

## Internal Admin & Planner FAQ
- **Can scanning the same carton twice double-book stock?**
  No. `(sub_order_id, box_no)` is locked inside a database transaction: identical retries replay the original receipt idempotently, while changed quantities return `409 Conflict`.
- **How do I recover a failed outbox notification?**
  Inspect the error reason in the **Local Outbox** section under the **Scorecards** tab and click **Retry**.
- **Why is global search disabled?**
  Subcontract drawings and pricing are strictly tenant- and vendor-scoped; queries only support explicit authorized filters (`orderNo`, `lotNo`, `status`, `vendorId`).

## AI Assistant Boundaries
- **Allowed**: Read-only progress queries within caller scope, quantity conservation checks, drafting expedite reminders and exception summaries.
- **Strictly Prohibited**:
  1. Never disclose another vendor's price notes, quotes, or unauthorized orders to an external vendor.
  2. Never auto-confirm drawing change requests, release holds, revoke share grants, or close orders—all high-consequence actions must be reviewed and confirmed in the UI.
