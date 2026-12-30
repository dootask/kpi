---
id: flags.overview.concept.en
title: Feature Flag Evaluation Priority and Deterministic Bucketing
type: concept
feature: flags
scope: end-user
locale: en
aliases:
  - How does feature flag rule evaluation order work
  - Why does expanding percentage rollout preserve existing users
  - How are dev staging and prod environments isolated
related_tools: [listFlags, simulateEvaluation]
related_pages: [application]
prerequisites:
  - Feature Flags app is installed in the workspace
negative:
  - Feature Flags is not an authorization system or secret vault; never store credentials in flag values
  - AI assistants only have read-only, simulation, and diff access and cannot publish production changes
last_verified: v1.11.0
---

# Feature Flag Evaluation Priority and Deterministic Bucketing

Feature Flags maintains strictly isolated runtime configurations across `dev`, `staging`, and `prod`. Every published change creates an incrementing revision and atomically swaps an immutable in-memory snapshot.

## Strict Evaluation Priority
Both the Go server evaluator and TypeScript client evaluator enforce the exact same deterministic order:
1. **Kill Switch**: Immediately returns the configured off variant and overrides all targeting rules.
2. **Flag Disabled**: Returns the off variant when the flag is toggled off.
3. **Prerequisites**: Recursively verifies required prerequisite flags in the same environment; cyclic dependencies (e.g., A->B->A) are rejected at save and publish time.
4. **Explicit Exclusion**: Subjects listed in `excludedSubjects` receive the off variant immediately.
5. **Ordered Rules (First Match Wins)**: Evaluates enabled rules sequentially against active time windows, whitelists, attribute segments, inline conditions, and deterministic percentage bucketing.
6. **Default Fallback**: Returns the flag's default variant when no rule matches.

## Deterministic SHA-256 Bucketing
- The canonical input `envKey:flagKey:subjectKey` is hashed with SHA-256, taking the first 4 bytes as a big-endian unsigned integer modulo `10000` (bucket `0–9999`).
- Threshold comparison uses strict less-than (`bucket < percentage * 100`). Because expanding rollout from 5% to 20% never rotates the salt, 100% of subjects matched at 5% remain matched at 20%.
- Multivariate weights use an independent `:variant` salt suffix. Requests missing `subjectKey` never hit percentage rules randomly and safely fall through.
