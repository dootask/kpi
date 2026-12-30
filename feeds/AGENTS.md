# Team Feeds (`feeds`) — Project Memory

- **AppID**: `feeds` (CN: 资讯雷达 / EN: Team Feeds)
- **Layout**: Flat A-type plugin repository (`0.1.0/`, `src/backend`, `src/frontend`, `.build.yml`)
- **Backend**: Go 1.25 (`CGO_ENABLED=0`, `net/http`, `database/sql` + `modernc.org/sqlite` WAL, `golang.org/x/net/html`), single binary in Alpine 3.20 runtime image (`dootask/feeds:0.1.0`).
- **Frontend**: React 19 + Vite 7 + Tailwind CSS v4 + Radix UI + Lucide + QRCode, precompressed `.br` & `.gz` static assets served with `Accept-Encoding` negotiation.
- **Security & Compliance**:
  - Strict SSRF guard on URL preflight, DNS resolution, dial, and every HTTP redirect hop.
  - Strict HTML sanitizer stripping `<script>`, `<iframe>`, `<img>` tracking pixels, inline event handlers, and auto-loaded third-party assets.
  - Personal `read_marks` strictly isolated per `user_id`; team `triage` shared per channel without altering personal read state.
  - Public curated shares strictly filter `source.scope = 'public_team'` and `triage.approved_for_public = 1`, exposing only approved title, source name, publish date, and original URL.
  - UI follows `UI_GUIDELINES.md`: transparent `body`, semantic tokens, dual-effect `useAnimatedPresence` with `offsetHeight` flush, `@media (pointer: coarse)` inside `@layer components`, never hijacks `Cmd/Ctrl+K`, right drawers with left close button and `holdDrawerCapsule()`.
