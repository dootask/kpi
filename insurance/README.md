# Insurance Claims Workbench (`insurance`)

Enterprise-side insurance policy and claim lifecycle workbench covering policy terms & endorsements, incident reporting with multi-policy coverage matching, versioned document revisions & frozen submission manifests, timezone-aware manually verified deadlines, transparent recovery estimation, dual-review settlement limit consumption, phased payout receipt verification, and dispute retention holds.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Insurance Claims Workbench (`insurance`) Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Scope & Boundaries

- **Core Focus**: Enterprise claim tracking for property, vehicle, and employer/group liability policies—managing coverage windows, evidence revisions, deadlines, insurer settlement decisions, limit ledgers, and payout receivables.
- **Explicit Exclusions**: Does not perform underwriting, pricing, automated fraud scoring, medical diagnosis, bank statement reconciliation, payment execution, or legal adjudication. Estimates and countdowns never replace policy wording or legal counsel.
- **Privacy Isolation**: System administrator configuration roles do **not** implicitly grant access to injury summaries, medical evidence, or beneficiary information; explicit privacy authorization is enforced server-side across APIs, attachments, exports, and AI assistant queries.

## Architecture

- **Backend**: Single-binary MoonBit 1.0 Native server + SQLite WAL (`PRAGMA foreign_keys = ON`) + controlled local attachment directory.
- **Frontend**: Embedded React 19 + Vite + Tailwind CSS v4 SPA with pre-compressed `.br` and `.gz` assets, full dark/light semantic tokens, responsive desktop tables / mobile cards, and bilingual (zh/en) i18n.
- **No Global Search Hook**: Explicitly does not implement or register the workspace global `search:` protocol.
