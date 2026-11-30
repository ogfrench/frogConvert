---
id: claim-one-shot-before-side-effects
type: practice
summary: Claim one-shot actions before side effects; return the first completed result to retries.
concern: data
stack: [any]
severity: should
last_verified: 2026-10-26
status: active
derived_from: [2026-10-26-claim-a-one-shot-action-before-its-side-effects]
related: [claim-shared-work-atomically]
---

Use an atomic pending claim that outlives the work. Reject concurrent retries; release the claim only if no side effect occurred. Reconcile partial failures before retrying.
