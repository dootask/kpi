# Technical Submittal

End-to-end engineering technical submittal workbench for construction materials, equipment, samples/mockups, construction plans, shop drawings, and method statements.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Technical Submittal Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Template-Driven Submittal Creation**: Bind each submittal to project, discipline, drawing revision, specification clauses, supplier, applicable zones, and deviation notes.
- **Document Controller Precheck**: Verify mandatory fields, page counts, duplicate file hashes, and active drawing references. Returning missing items stays in precheck and never consumes a formal review round.
- **Serial & Parallel Multi-Party Review**: Configure supervisor, designer, and owner review routes with strict serial step gating and immediate parallel return-for-revision semantics, plus page-level annotations validated against document page counts.
- **Evidence-Gated Condition Closure**: Conditional approvals track owners and due dates; closing a condition requires linking an evidence file or recording a field inspection reference, and distribution is blocked until all conditions close.
- **Controlled Watermarked Distribution & Superseding**: Generate deterministic watermarked PDF packages bound to file SHA-256 digests, track recipient acknowledgements, and automatically mark prior distributed revisions as superseded with neutral warnings on download.
- **Workday Clock & Metrics Dashboard**: Track first-pass approval rate, average rounds, overdue counts, condition closure time, and net working days excluding weekends and documented pause intervals.
