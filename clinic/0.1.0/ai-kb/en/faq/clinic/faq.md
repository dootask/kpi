# Clinic Operations FAQ

## 1. Why are patients excluded from global workspace search?
To protect medical privacy and least-privilege boundaries, Clinic Operations intentionally does not implement global host `search:`. Patient queries require authenticated access filtered by appointment number, internal patient code, or phone last 4 digits.

## 2. Can front-desk staff view clinical notes or vitals?
No. The `frontdesk` role has `clinical_read = false`. All clinical notes, diagnoses, vitals, allergies, and clinical attachments are stripped by the backend API; only operational status and external billing references are returned.

## 3. Does Clinic Operations handle billing or pharmacy inventory?
No. It references external billing status (`unbilled / pending_external / paid_external / refunded_external`) and external receipt IDs without performing accounting, insurance claims, or drug inventory management.
