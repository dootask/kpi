# Standard Safety Incident Workflow

1. **Rapid Field Reporting**: Tap Quick Report to capture location, time, type, severity, people count, and photos. Offline reports queue locally with `clientSeq` deduplication; high-risk actions require online review.
2. **Triage & Scene Controls**: Confirm severity (with upgrade basis or manager downgrade approval), manage isolation/LOTO controls, and upload verified evidence attachments.
3. **Investigation & Root-Cause Analysis**: Build verified timelines, 5-Why chains, and barrier assessments separating direct, root, and system causes. Citing `non_compliance` alone is rejected.
4. **Corrective Actions & Verification**: Assign Engineering, Administrative, Training, or PPE controls with verification criteria and due dates. Every verification (`pass`, `fail`, `waived`) requires a reason; `fail` automatically reopens both the action and incident.
5. **Independent Closure & Append-Only Addenda**: Once all actions are verified/waived, a reviewer other than the original reporter closes the incident. Original facts become immutable; later updates are appended as new addendum versions.
