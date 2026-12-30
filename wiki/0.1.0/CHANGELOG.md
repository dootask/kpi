## 0.1.0

- Initial release of **DooTask Wiki & Help Center (`wiki`)** built on MoonBit 1.0 Native + SQLite WAL + React 19 Vite SPA.
- Multi-space organization with fine-grained permissions (`all_write`, `all_read`, `restricted` to selected users/departments) and per-space toggleable login-free **Public Help Center** (`/p/:spaceSlug`, `/p/:spaceSlug/:docSlug`) with transparent iframe embed (`?embed=1&hideHeader=1&theme=dark`).
- Infinite-depth collapsible document tree, Edit / Split Preview / Read modes, `/` slash command menu, `Ctrl+V` clipboard screenshot auto-upload, floating TOC outline, Prev/Next navigation, and 5 built-in templates.
- Document lifecycle (`draft` / `published` / `needs_review`), freshness review cycle alerts, automatic version snapshots with red/green line-level Diff viewer and one-click rollback.
- Full-text search with permission isolation, mandatory read acknowledgements, comments, one-click DooTask task conversion, Markdown export & print view, visitor helpfulness feedback loop, and `.xlsx` analytics reporting.
