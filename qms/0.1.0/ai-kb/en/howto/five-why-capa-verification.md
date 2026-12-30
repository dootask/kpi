# 5-Why Example, CAPA Dependencies, and Effectiveness Verification

## Reproducible Case Example: `Q-2026-0017` (Masked Reference)
- **Context**: Shenzhen Plant 1 `P-DRONE-01` lot `LOT-SZ-260412`, incoming M3 screw torque measured 0.62 N·m vs spec 0.85±0.05 N·m, Severity S2, Owner Lin Min, CAPA due 2026-05-10.
- **5-Why Chain** (Evidence refs: `WI-IQC-018-R2`, `Torque-Lab-Report-260413.pdf`):
  1. Residual fastening torque on drone arm below specification;
  2. Thickened zinc-passivation plating (14.2 μm vs 6–10 μm) raised friction coefficient;
  3. Supplier plating bath temperature drifted +6°C without alarm interlock;
  4. IQC checked thread gauges only without destructive torque sampling;
  5. Incoming inspection specification `WI-IQC-018` omitted torque testing for load-bearing fasteners.
- **Customer Privacy Masking**: Whenever citing customer complaint cases (such as `Q-2026-0018`), mask customer identifiers (e.g., `SC***Grid`) and cite case numbers plus evidence IDs.

## Acyclic CAPA Dependencies (DAG)
- Action types: `corrective`, `preventive`, `doc_change`, `training`.
- Prerequisites form a directed acyclic graph (e.g. `CAPA-0017-3` depends on `CAPA-0017-2` depends on `CAPA-0017-1`). Circular dependencies are rejected automatically, and dependent actions cannot complete before their prerequisites.

## Effectiveness Verification Sampling
- Creating a verification plan freezes `plan_sample_size` (the denominator), observation window, and pass threshold.
- Recording results strictly enforces `pass + fail + invalid = observed`. Pass rate uses the frozen `plan_sample_size` denominator.
- Example: With 30 planned samples and 100% threshold, recording 29 pass + 1 fail (96.67%) automatically marks verification `failed`, preserves the Round 1 evidence, and returns the case to `actioning`.
