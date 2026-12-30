# Precheck Checklist, Lifecycle & Review Routing

- **Lifecycle**: `draft -> precheck -> under_review -> revise_required -> approved_with_conditions / approved -> distributed -> superseded`.
- **Precheck**: Verifies required fields, valid (non-superseded) drawing references, non-duplicate SHA-256 uploads, and optional mandatory test reports. Returning missing items stays in `precheck` and **never** increments `formal_round_count`.
- **Serial & Parallel Review**: Steps with lower `step_order` must finish before later steps can decide. Within a parallel step group, any single `revise_required` decision immediately moves the submittal to `revise_required`.
- **Page-Level Annotations**: Review comments validate `1 <= page_number <= document.page_count` and reject out-of-range page numbers.
