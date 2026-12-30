# Worked Example: Vernier Caliper `CAL-SZ-0142` & OOT Disposition

## Example 1: Passing Vernier Caliper `CAL-SZ-0142`
- **Asset**: Digital Vernier Caliper, range `0-150 mm`, resolution `0.01 mm`, Class 1 accuracy, tolerance `+/- 0.03 mm`, owner Zhou, location Shenzhen Plant 1 - Precision Machining Workshop 2.
- **Certificate**: `CERT-2026-0418`, calibrated `2026-04-18`, valid until `2027-04-18`, expanded uncertainty `U = 0.01 mm (k=2)`.
- **Three-Point Readings**:
  | Point | Standard (mm) | Measured (mm) | Error (mm) | Verdict |
  |---|---:|---:|---:|---|
  | 25 mm | 25.00 | 25.01 | +0.01 | Pass |
  | 75 mm | 75.00 | 75.02 | +0.02 | Pass |
  | 150 mm | 150.00 | 150.01 | +0.01 | Pass |
- **Status**: `calibrated` (approved for shopfloor pre-use check and usage logging).

## Example 2: Out-of-Tolerance `+0.08 mm` Quarantine & Impact Assessment (`CAL-DG-0064`)
- Depth caliper measured `100.08 mm` at the `100.00 mm` point (error `+0.08 mm` exceeding `+/- 0.03 mm`).
- Upon quality review confirmation:
  1. Instrument transitions to `quarantined` and rejects new usage logs unless a quality lead issues an earlier-expiring temporary release.
  2. All usage logs since the last passing calibration (`2026-06-10`) and their work orders are frozen into impact assessment `IA-2026-0009`.
  3. Follow-up re-inspection findings can only be appended as new conclusion entries without overwriting original scope.
