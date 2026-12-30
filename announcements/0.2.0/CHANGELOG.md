## Changed

- Rebuilt the backend as a native single-binary service with a lightweight SPA frontend, dramatically reducing container image size and runtime memory usage while preserving 100% in-place compatibility with existing 0.1.0 data and attachments.
- Added one-click Excel (`.xlsx`) and CSV receipt list exports in the Read / Unread Stats panel via temporary 60-second download links.
- Hardened attachment upload validation with content sniffing against disguised script payloads and one-time download links.
- Improved tab switching and drawer exit transitions to keep list and detail content steady without flicker.
