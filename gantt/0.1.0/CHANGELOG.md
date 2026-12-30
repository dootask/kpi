## 0.1.0 (2026-12-26)

### Added
- **Direct DooTask Project & Task Integration**: Real-time multi-project sync (`api/project/lists`, `api/project/column/lists`, `api/project/task/lists`) with persistent user project-selection memory.
- **Dual Gantt Views & Unscheduled Pool**:
  - Hierarchical Task Tree Gantt (`Project -> Column -> Parent/Subtask`) with 4 zoom scales (Day / Week / Month / Quarter), Today red line, weekend shading, and overdue highlights.
  - Member Resource Swimlane view with real circular avatars, automatic overlapping sub-lane stacking, Schedule Conflict badges, and saturation percentage.
  - Collapsible Unscheduled Task Pool with one-click date assignment.
- **Interactive Drag Scheduling & Batch Write-Back**: Drag bars to shift dates or resize start/end handles; review diffs in Pending Schedule Changes queue and batch write back to DooTask via `api/project/task/update`.
- **Advanced PM Suite (Local SQLite WAL)**:
  - FS/SS/FF Task Dependencies with cycle detection (`HTTP 409 CYCLE_DETECTED`), SVG Bezier arrows, Critical Path highlighting, and one-click Cascade Shift.
  - Project Milestones (diamond markers) and Baseline Snapshots with variance comparison (`+Nd` / `-Nd`).
  - Read-only Client Share Links with cryptographic tokens, optional password/expiration, and `?embed=1&hideHeader=1` transparent embedding.
  - Lazy-loaded 2-sheet `.xlsx` export via 60s one-time download short links.
