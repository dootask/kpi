---
id: commission-concept-overview-en
locale: en
feature: commission-core
related_tools:
  - getMe
  - getDashboard
  - getMyEarnings
  - explainEarning
  - simulatePlan
last_verified: "2026-12-29"
---

# Sales Commission Core Concepts & Math Guarantees

Sales Commission is an auditable commission workspace engineered for sales, supervisors, operations, payroll, and finance teams. All monetary values use **integer cents** and all rates/splits use **integer basis points (`10,000 bps = 100%`)** to eliminate floating-point drift.

## 1. Progressive vs Retroactive Cliff Tiers
Suppose Tier 1 is `0 – 10,000` at `5%` (`500 bps`) and Tier 2 is `> 10,000` at `10%` (`1000 bps`). At a cumulative base of **12,000**:
- **Progressive (`progressive`)**: `10,000 × 5% + 2,000 × 10% = 500 + 200 = 700.00`. Multi-order periods use the cumulative difference `F(after) - F(before)`.
- **Retroactive Cliff (`cliff`)**: Crossing into Tier 2 applies 10% across the entire cumulative base: `12,000 × 10% = 1,200.00`.

## 2. Multi-Owner Splits & Exclusive Modes
- Basis points across all owners on an order must strictly sum to **10,000 bps**. Remainder cents are distributed using the **Largest Remainder Method + deterministic user ID order** (e.g., splitting `0.01` across 3 members with `3334/3333/3333` sums strictly to `0.01`).
- **Personal Cumulative (`personal_cumulative`)** and **Deal Pool (`deal_pool`)** split modes are mutually exclusive and validated on save.

## 3. Roles & Strict Privacy Isolation
- **Sales**: May view only their own earnings, statements, and disputes. Any request for another member's data is rejected with `403 Forbidden`.
- **Supervisor / Ops / Payroll / Finance**: Manage team splits, CSV imports, plan versions/simulations, dispute rulings, immutable financial locks, and payroll CSV exports.
- **Forbidden Actions**: AI assistants must never disclose or estimate another colleague's commission. Escalating a dispute to a workspace task never includes income or commission amounts in the task body.
