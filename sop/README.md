# Standard Operating Procedures (SOP)

Executable Standard Operating Procedures workspace designed for procedure owners, independent reviewers, shift leads, frontline executors, and observation reviewers.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Standard Operating Procedures (SOP) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Core Capabilities

- **DAG Step Authoring & Validation**: Configure sequential or parallel steps, conditional exception branches, required measurements/photos, critical step locks, and dual sign-off requirements. Built-in graph validation catches cycles, unreachable nodes, and unassigned critical roles before publication.
- **Version Control & Major-Change Re-Acknowledgement**: Immutable version lifecycle (`draft` → `in_review` → `approved` → `scheduled` → `effective` → `superseded` / `withdrawn`) with structured diffs, major-change mandatory re-acknowledgement, and emergency withdrawal that pauses active runs without silently upgrading their version.
- **Site/Role Authorization & Personal Acknowledgement Gating**: Scope audiences by site, role, and validity dates. Starting a run requires all mandatory roles to be staffed and personally acknowledged on the exact SOP version—delegated clicking is prohibited.
- **Step-by-Step Execution & Interlocks**: Desktop split-pane runner and single-step mobile execution view with required field validation, exception branching and pause, dual sign-off separation of duties, authorized non-critical skips, shift handoffs with role/ack verification, and append-only post-completion amendments.
- **Denominator-Separated Metrics**: Track version acknowledgement coverage against frozen requirements and execution completion rate against non-cancelled due runs (cancelled runs reported separately).

## Demo Data

First startup preloads a realistic fictional demo site (**Qinghe Bakery · Hongqiao Store**) with `SOP-KD-001 Opening Food Operations` v1 & v2 (major change extending sanitization contact time from 3 to 5 minutes), active runs, pending acknowledgements, and exception/handoff scenarios.
