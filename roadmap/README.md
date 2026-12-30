# Roadmap — Multi-Space Product Feedback, Priority Matrix & Changelog

A lightweight, full-featured product feedback and public roadmap workspace designed to close the loop between external users and internal product/engineering teams.

<!-- github-only-start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview_dark.webp">
  <img alt="Roadmap — Multi-Space Product Feedback, Priority Matrix & Changelog Preview" src="docs/preview.webp">
</picture>
<!-- github-only-end -->

## Key Capabilities

- **Multi-Space Workspaces & Dedicated Public Portals**: Organize feedback by product line or module with custom URL slugs, accent colors, welcome notices, guest permissions, and bound notification group chats. Switch seamlessly between the unified All Spaces view and individual isolated spaces, each with its own `/apps/roadmap/p/:slug` portal and transparent `?embed=1` embed code.
- **RICE Quantification & Impact × Urgency Matrix**: Score requests with Reach, Impact (1–5), Confidence (10–100%), Effort (person-days ≥ 0.5), and Urgency (1–5) with automatic server-side RICE persistence. Visualize priorities across a four-quadrant matrix (Do Now / Plan Next / Schedule Soon / Monitor Later) and sort the feedback pool by RICE score.
- **Real-Time Duplicate Detection & Customer Value Tiers**: Detect similar existing suggestions while typing a title in both internal and public submission forms, allowing instant one-click upvoting instead of duplicates. Classify requests by customer tier (Standard / Core Customer / Strategic Account) and linked account name.
- **Group Push Alerts, Status Subscriptions & UTF-8 BOM CSV Export**: Automatically push new public portal submissions to the space's bound product group chat; let internal members and external guests subscribe to status changes with persistent notification logs; export filtered views as UTF-8 BOM CSV spreadsheets in one click.
- **Complete Review Workflow, Roadmap Kanban & Changelogs**: Manage requests across five lifecycle stages, merge duplicates (consolidating unique votes and subscribers), convert adopted ideas into workspace tasks, showcase a three-column roadmap board, publish versioned changelogs, and embed public portals transparently via `<iframe>`.
