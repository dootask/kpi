# Condition Closure, Watermarked Distribution, Superseding & Workday Clock

- **Condition Closure Gate**: Closing an approval condition requires either a linked uploaded evidence file (`evidenceFileId`) or a field inspection record reference (`fieldRecordRef`). Distribution is blocked while any open condition remains.
- **Controlled Distribution & Immutability**: Issuing an approved revision generates a deterministic watermarked PDF bound to file SHA-256 digests and records recipient acknowledgements. Revision numbers strictly increase (`R1 -> R2 -> R3`), and distributed/superseded revisions cannot be deleted.
- **Automatic Superseding**: Distributing a newer revision automatically marks previous distributed revisions `superseded`. Downloading a superseded package or file returns HTTP 410 with a neutral notice identifying the active revision and applicable zones.
- **Workday Clock**: Counts Mon–Fri working days only and subtracts documented pause periods (pause requires an explicit reason).
