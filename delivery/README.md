# Proof of Delivery

An end-to-end **Proof of Delivery (POD)** workspace built for dispatchers, delivery drivers, and back-office review clerks to manage outbound fulfillment from warehouse loading to verified customer sign-off and return clearance.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Proof of Delivery Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Route Dispatch & Scheduling**: Import order lines via UTF-8 BOM CSV templates, reuse standard route templates, assign drivers and vehicles, manually reorder stops, handle multi-order stops and split deliveries, track time windows, record every reassignment with incremented `dispatch_version`, and print A4 loading manifests.
- **Large-Touch Driver Single-Stop Execution**: Dedicated touch-friendly single-stop view for barcode load verification, arrival check-in, item-by-item accepted/rejected/shortage/redelivery counters, explicit proxy-sign attribution (reason required), evidence photo upload, and handwritten canvas signature with pre-sign confirmation.
- **Weak-Network Resilience & Concurrency Protection**: Local draft persistence with a fixed bottom `"Pending Sync N"` bar and client idempotency keys (`device_event_id`) prevent duplicate increments on offline retries. Combining `dispatch_version` and current driver checks strictly rejects stale driver uploads (`409 Conflict`) after reassignment.
- **Strict Quantity Conservation & Route Closure Gate**: Enforces `Dispatched = Net Signed + Returned + In Transit/Redelivery + Pending Loss + Settled Loss` on every line. Server-side closure gates block closing any route until all stops are completed, all rejected goods are scanned back at the warehouse, and all shortages/damages are adjudicated.
- **Isolated Single-Stop POD & Customer Portal**: Generates tamper-evident POD numbers and SHA-256 digests, isolated A4 and 80mm thermal receipts (never exposing sibling stops on the same route), dispute amendment trails that preserve original receipts, formula-injection-safe returns CSV export, and revocable time-limited customer QR/embed portals (`?embed=1&hideHeader=1&theme=light|dark&lang=zh|en`).
