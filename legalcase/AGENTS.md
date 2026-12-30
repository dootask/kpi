# Legal Case (`legalcase`) Repository Guidelines

- **Tech Stack**: MoonBit 1.0 Native backend (`src/backend/`, synced `_moonbit-kit` in `src/packages/`) + SQLite WAL + React 19 / Vite 7 / Tailwind v4 SPA (`src/frontend/`).
- **Routing**: Served under `/apps/legalcase/` with API prefix `/apps/legalcase/api`, including federated search endpoint `GET /api/unified-search` (`search:` protocol §1.5) enforcing per-case visibility and privilege isolation.
- **Invariants**:
  1. Conflict hits must place matters in `conflict_hold`, block `/open`, and redact `strategyNotes`.
  2. Deadlines enforce optimistic locking (`expectedVersion`), retain `previousDueDate` & `changeReason`, and use configured statutory calendars.
  3. Evidence `source` and `sha256Hash` are immutable; duplicate hashes warn without overwriting; privilege level never auto-downgrades below parent.
  4. Issued document revisions are immutable; modifications must create correction revisions.
  5. External counsel portals strictly exclude `strategyNotes`, internal events, and non-external documents; revoked/expired grants return 403.
  6. Case closure requires all mandatory checklist items (including approved/issued judgment, arbitral award, or settlement); closed cases only permit preservation events or formal reopen.
- **UI Compliance**: Follow workspace `../UI_GUIDELINES.md` (host tokens, transparent canvas, dual-effect `useAnimatedPresence`, `@layer components` coarse pointer rules, left-placed drawer close button + `holdDrawerCapsule()`, independent `<Suspense>` per lazy drawer, no `Cmd/Ctrl+K` hijack).
