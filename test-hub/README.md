# Test Hub & QA

Skip copying giant spreadsheets before every release. Keep reusable test cases organized by module, freeze a regression plan for each build, track pass rates as you execute, and turn failed checks into bug tasks on the spot.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Test Hub & QA Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Modular Test Case Library**: Organize cases per project in nested module folders with auto-numbered codes (`TC-001`), priorities (P0–P3), test types (Functional, Interface, Performance, Security, Compatibility), preconditions, and step-by-step Action + Expected Result pairs. Batch-edit priorities, move modules, duplicate cases, or bulk import/export with an Excel template.
- **Frozen Release Test Plans**: Pick regression cases from the library to create a versioned test plan. Selected cases are frozen as a snapshot so future edits to your master library never alter past release runs.
- **Fast Execution Workbench**: Filter runs by status or keyword, log per-step outcomes and actual notes, and mark Pass, Fail, Blocked, or Skipped. Auto-advance jumps straight to the next untested case on Pass or Skipped—while intentionally staying put on Fail or Blocked so you can file a bug immediately.
- **Two-Way Bug Task Sync**: Click **Create Bug Task** on any failed or blocked case to open a task prefilled with preconditions, steps, and observed behavior—or link an existing task—and sync bug completion status back in one click.
- **Automated Release Gate & Reporting**: Track live pass rate, execution coverage, module health, and open blockers. Built-in release verdicts automatically flag **Ready to Ship**, **At Risk**, or **Block Release** (any unresolved P0 failure or blocker blocks release; remaining untested items or pass rates under 95% flag risk). Push summaries to group chat or export Excel reports anytime.

## Who Uses It

- **QA Teams**: Build reusable regression suites and speed through smoke and pre-release testing
- **Product & Release Leads**: Review module health, pass rates, and P0 blockers before signing off a launch
- **Developers**: Receive actionable bug tasks complete with reproduction steps and observed results

## Getting Started

1. Open **Test Cases**, create your project module tree, and add cases directly or bulk-import them using the Excel template.
2. Before a release, open **Test Plans**, click **New Plan**, and pick the cases to freeze into this build's regression run.
3. Click **Execute Run** to work through cases, turn any failure into a bug task on the spot, and share or export the summary from **QA Reports**.

<!-- github-only-start -->
---

## About DooTask

This plugin is built for **[DooTask](https://github.com/kuaifan/dootask)**, an open-source project collaboration and team messaging platform. Install it with one click from the DooTask App Store.

- Main Repository: [https://github.com/kuaifan/dootask](https://github.com/kuaifan/dootask)
- Website: [https://www.dootask.com](https://www.dootask.com)
<!-- github-only-end -->
