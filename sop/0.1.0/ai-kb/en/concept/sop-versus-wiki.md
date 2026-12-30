---
id: sop-concept-versus-wiki-en
locale: en
feature: sop-versus-wiki
related_tools:
  - getProcedureVersion
last_verified: 2026-12-29
---

# SOP Manual vs. Knowledge Base Wiki

## Role Prerequisites
- Intended for procedure owners, independent reviewers, role executors, and shift leads.
- Calling `getProcedureVersion` requires read access to the procedure's workspace scope.

## Core Distinction
1. **Knowledge Base / Wiki** handles long-form policies and reading (e.g. "Read the opening food-safety guideline").
2. **Standard Operating Procedures (SOP)** references knowledge pages for guidance while centering on **executable DAG steps, predecessor interlocks, role acknowledgement, measurement/photo evidence, and instance audit trails** (e.g. "Record cold storage temperature and complete 5-minute dual sign-off sanitization").
3. Version acknowledgement only proves acceptance of responsibility for a specific SOP version—it does not substitute for actual execution, legal e-signatures, or hardware safety interlocks.

## Example Input & Expected Output
- **Input**: Call `getProcedureVersion` with `id = ver-kd-001-v2` (Qinghe Bakery Hongqiao · `SOP-KD-001` v2).
- **Expected**: Returns the 5 steps, conditional edges, structured diff against v1 (sanitization contact time 3 min → 5 min), and acknowledgement status.

## Failure Recovery
- A `404` response indicates an invalid version ID or missing site/workspace scope; confirm with the procedure owner.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Overwriting an effective SOP version in place or asking AI to approve, publish, acknowledge, or submit steps on a user's behalf.
- **Counterexample**: Reading an internal handbook article does not satisfy the mandatory `sanitize_tools` dual sign-off gate; the run remains blocked from completion.
