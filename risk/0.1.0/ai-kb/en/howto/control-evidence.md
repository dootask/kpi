---
id: risk-howto-control-evidence-en
locale: en
feature: control-evidence
related_tools:
  - listControlRuns
last_verified: 2026-12-29
---

# Shared Control Single-Denominator Counting and Evidence Testing

## Role Prerequisites
- Control executors, risk owners, and independent reviewers can inspect periodic runs via `listControlRuns`.

## Core Rules
1. **Single Denominator**: When one shared control covers multiple risks (such as backup supplier qualification covering both `FX-001` and `FX-002`), only **one** `control_runs` entry is created per control period.
2. **Completion Rate**: Completion rate equals passed control runs divided by total due control runs in the period (`0/1` before pass, `1/1` after independent test passes — never `2/1`).
3. **Missing Evidence vs. Failed Test**: Unsubmitted runs count as missing evidence; submitted runs that fail independent testing count as failed tests. Uploading a file never automatically marks a control effective.

## Example Input & Expected Output
- **Input**: Call `listControlRuns` with `period=2027-Q1`.
- **Expected**: Returns deduplicated periodic control runs alongside `passedCount`, `missingEvidenceCount`, `failedTestCount`, and `totalRuns`.

## Failure Recovery
- When a control test fails, the executor uploads a revised evidence version and resubmits for a new independent test.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Executors cannot self-test their own submitted evidence; uploading files cannot auto-pass controls.
- **Counterexample**: Control executor Sun Yue attempting to self-test a submitted run receives `403`.
