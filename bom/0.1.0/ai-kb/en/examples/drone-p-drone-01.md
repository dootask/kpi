# Reproducible Example: Exploding 100 Sets of `P-DRONE-01` Rev `R3`

## Context
- **Product**: `P-DRONE-01` (Drone Airframe), Revision `R3` (`MBOM`, effective)
- **Factory**: Shenzhen Plant 1 (`FAC-SZ-01`)
- **Batch Quantity**: `100` sets, As-Of Date `2026-05-01`, Alternative Strategy `primary`

## Exact Rational Results (Zero Floating-Point Drift)
1. **`M3-螺钉` (M3×8 Socket Screws)**:
   - Per set: `24 PCS`, scrap rate: `2%` (`200 bps`)
   - Net for 100 sets: `24 × 100 = 2400 PCS`
   - 2% scrap: `2400 × 200 / 10000 = 48 PCS`
   - **Gross Demand**: `2448 PCS` (exact rational `2448/1`)
2. **`A100-碳板` (Carbon Center Plate)**:
   - Per set: `1 PCS`, scrap rate: `2%` (`200 bps`)
   - **Gross Demand**: `102 PCS` (exact rational `102/1`)
3. **Alternative Group `M3-SS304/M3-TI`**:
   - Per set: `12 PCS`, scrap rate: `2%`
   - `primary` selects `M3-SS304` (`1224 PCS`); `substitute` switches to titanium `M3-TI` (`1224 PCS`).
4. **`WIRE-SIL-16AWG` (Fractional Cut Length)**:
   - Per set: `1/3 M` → 100 sets preserves exact fraction **`100/3 M`** (`33.3333` decimal).
5. **`ADH-EP-01` (UOM Conversion + Phantom Pass-Through)**:
   - Top-level `1/200 KG` converts via `1 KG = 1000 G` to `5 G/set` (`500 G` for 100 sets) plus `4 arms × 2 G` passed through phantom `PH-FASTENER-KIT` (`800 G`) → **Total `1300 G`** with both parent paths traced.
