---
id: access-review-concept-sde-en
locale: en
feature: snapshot-decision-execution
related_tools:
  - getReviewCampaign
last_verified: 2026-12-29
---

# Distinguishing Snapshot Facts, Review Decisions, IT Execution, and Independent Verification

## Role Prerequisites
- Applies to system owners, department managers, resource owners, IT executors, independent verifiers, and audit observers.
- Calling `getReviewCampaign` returns only campaigns within the caller's authorized business domain, along with separated coverage and revocation completion metrics.

## Core Distinctions
1. **Snapshot Facts**: Immutable point-in-time exports from target systems (such as `ERP-DEMO` snapshot `Q1-BASE` at Yuanhang Trade) preserving all group inheritance paths and completeness declarations.
2. **Review Decisions**: Retain, revoke, downgrade, or time-boxed exception decisions recorded by managers and resource owners with written business justification. **A manager's revocation decision does not mean access has been revoked.**
3. **IT Execution Reports**: Claiming a revocation task (`dispatched`) with an external ticket and reporting removed paths (`reported_done`) does not count toward verified revocation completion.
4. **Independent Verification**: An independent verifier (distinct from the IT executor) validates against a **complete** follow-up snapshot that every inheritance path has been removed before marking `verified`.

## Example Input & Expected Output
- **Input**: Call `getReviewCampaign` with `id = cmp-2027-q1`.
- **Expected**: Returns baseline snapshot `Q1-BASE`, frozen review denominator `5`, independent revocation completion rate, and open conflict counts.

## Failure Recovery
- A `404` response indicates the campaign does not exist or belongs to an unauthorized domain. If closing returns `422`, review `blockingItems` to complete undecided items or unverified revocations.

## Prohibited Actions & Redacted Counterexample
- **Prohibited**: Treating a manager's revoke recommendation or IT ticket dispatch as completed revocation; storing passwords or access tokens in snapshots or audit logs.
- **Counterexample**: A user in the isolated finance domain querying `cmp-2027-q1` receives a neutral `404` without exposing campaign metadata or counts.
