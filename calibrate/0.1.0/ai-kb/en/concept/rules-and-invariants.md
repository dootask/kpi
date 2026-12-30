# Core Rules, State Machine & Metrology Invariants

## 1. Instrument Lifecycle States
`active` <-> `due_soon` -> `sent_out` -> `awaiting_review` -> `calibrated` or `failed` -> `quarantined` -> `retired`.
Pause flags (`lent_out`, `inactive`, `lost`, `sealed`) suspend scheduled reminders while preserving audit reasons.

## 2. Exact Error Calculation & Unit Conversion
- Every calibration point computes `error = measured - standard` using fixed-point decimal integer arithmetic (zero floating-point drift), freezing unit conversion factors (e.g., `mm <-> um`) and rounding mode (`half_up` / `half_even`) on the record.
- Any point with `|error| > tolerance` flags the calibration as out-of-tolerance (OOT).

## 3. Certificate Constraints & Upload Security
- Certificate numbers are unique per workspace scope; duplicates return `409 Conflict`.
- `validUntil` must be greater than or equal to `calibrationDate` (no reversed date ranges).
- Uploaded certificate PDFs and images undergo extension, magic-byte, and 20 MB size validation, and downloads enforce authentication and scope checks.

## 4. OOT Quarantine, Impact Assessment & Temporary Release
- Failed or out-of-tolerance calibrations immediately quarantine the instrument and block new normal usage logs (`409`).
- The system gathers every usage log from the last passing calibration date through discovery time to create an append-only impact assessment and product re-inspection task.
- Only a quality lead may grant a temporary release with an expiry strictly earlier than the regular due date, or re-qualify the instrument after passing re-calibration.

## 5. QR Labels & Scoped Scan Isolation
- Labels format safely across print pages (`break-inside: avoid`).
- Scanning a label exposes only authorized fields (code, name, status, expiry, restrictions, location) and hides calibration costs, lab remarks, and internal audit logs.
