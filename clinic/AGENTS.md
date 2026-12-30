# Clinic Operations (`clinic`) Agent Notes

- Stack: Go 1.25 single static binary (`CGO_ENABLED=0`, `modernc.org/sqlite` WAL + FK) + React 19 + Vite 7 + Tailwind CSS v4 SPA (precompressed `.br` & `.gz`).
- Route prefix: `/apps/clinic/` (API `/apps/clinic/api/*`).
- Explicitly does NOT implement global host `search:` protocol. Patient queries must be authenticated and filtered by `appointment_no`, `phone_last4`, or `patient_code`.
- Clinical content (`clinical_notes`, `vitals`, `allergy_summary`, clinical attachments) is strictly separated from operational status (`appointments`, `slots`, `checkins`, `queue_calls`, `billing_status_ref`).
- Follow workspace `../UI_GUIDELINES.md` and `../LOCAL_DEV.md`.
