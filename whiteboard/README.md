# Whiteboard

An infinite collaborative whiteboard workspace built for system architecture, process swimlanes, user journeys, priority matrices, wireframing, and real-time multi-user workshops.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Whiteboard Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Features

- **Infinite Hand-Drawn Canvas & Presentation Mode**: Sketch shapes, connectors, sticky notes, and freehand diagrams with automatic light/dark theme & language sync, plus a one-click distraction-free presentation mode (`Esc` to exit).
- **Curated Template Library & Custom Templates**: Start fast from 6+ ready-made visual templates (System Architecture, Swimlane Flowchart, User Journey Map, 2×2 Priority Matrix, Brainstorm Sticky Wall, Web/Mobile Wireframe) with live SVG previews, or save any board as a reusable team or personal template.
- **Real-Time Multi-User Collaboration & Access Control**: WebSocket room sync with live collaborator cursors and incremental merging. Configure per-board access (`Everyone can edit` vs `Selected editors only` via native organization member picker) enforced strictly on both REST and WebSocket layers.
- **External Guest Share Links (View / Comment / Co-Edit) & Passcode Protection**: Share external links with 3 permission tiers (`View only`, `Comment`, `Co-edit`), optional passcode verification, one-click link rotation, QR codes, and `?embed=1` transparent iframe snippets with automatic height reporting.
- **One-Click Duplicate, High-Res Export & Workspace Tasks**: Duplicate any board in one click; export transparent or solid PNG (1x/2x/3x), SVG, or browser-generated HD PDF (`pdf-lib`, zero upload); convert boards or review comments directly into workspace tasks.
- **Spaces, Snapshots & Recycle Bin**: Organize boards into color-coded spaces, restore automatic or manual version snapshots anytime, and recover accidentally deleted boards safely from the Recycle Bin.
