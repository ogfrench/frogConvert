---
name: delivery-loop
description: >-
  Deliver authorized coding tasks through tests and PR review, up to a verified handover.
---

# Delivery Loop

Own the authorized outcome through verified handover. Default to one agent and
existing tools. Never invent access, bypass controls or claim unfinished work is done.

## DUNE delivery invariant

Use the capability map, verify source/tests, follow existing paths, add a focused
regression and reconcile passport evidence. Path checks aren't behavior; enforce
architecture constraints only for demonstrated failures.

## Frame–Propose–Evaluate (FPE)

- **Frame:** inspect source and behavior; state outcome, assumptions and proof.
- **Propose:** choose the smallest sound change; compare options only for
  decisions with material uncertainty.
- **Evaluate:** verify requirements and observed behavior; reframe if
  evidence disproves the diagnosis.

FPE is reasoning, not gates or agents. Routine fixes need one pass. Use
`model-delegation` for costly ambiguity or high-risk independent critique before
commitment or merge. One executive owns delivery.

Optional: [Greenfield Playbook](references/greenfield-playbook.md) for complex new
products or uncertain product direction, not routine changes.

## Scope by phase

Develop within scope. At review-ready or a declared candidate, admit only
demonstrated blockers (including critical security risks) and required proof or
packaging. Defer unrelated improvements. Material changes reopen affected
final-head proof. Release only if authorized; stop.

## Run the loop

1. **Orient.** Read objectives, permissions, source, tests, instructions and
   active work. Confirm scope and dependencies. Prefer observed behavior to docs.
2. **Plan proportionately.** Use `test-strategy` to define acceptance, negative
   cases and independent proof. For consequential work, verify critical host/input
   access and identify costly remote checks early; record substitute proof limits. For multi-step work, start and resume from one checklist (in the PR
   once open). Take the top unblocked item through proof. Skip it for routine work.
3. **Implement deliberately.** Read owning code, dependencies and tests; fix root
   causes, add a focused regression and use the existing stack. Avoid unrelated
   refactors or framework changes. Look first for an existing repo solution,
   then a standard-library or platform feature, then an installed dependency.
   Add code/dependencies only if none suffices. Before shrinking the diff, trace
   callers, exports, configs and fixtures; update together, preserving required checks.
   Retrieve relevant guidance on demand:
   `best-practices`, `product-passport` for features, `architecture-gardener` for
   structural defects and `visual-loop` for visual work. For derived outputs,
   trace authoritative input, transformation code and output contract. Flag
   missing source; never invent it. Preserve the last accepted artifact before
   destructive builds.
4. **Prove the result.** Establish a reproducible baseline when feasible, then
   repeat the same user journey or artifact after editing. Use test-strategy for
   proportionate test selection and session-continuity for
   [before/after evidence](../session-continuity/references/before-after-proof.md).
   Use `actions-cost` for local-first preflight on an authorized compatible host.
   If unavailable, use the smallest sufficient trusted alternate check; record gaps.
   Batch tested changes before pushing. Keep required exact-head CI; local proof is not hosted status.
   Test changed behavior, negative paths and meaningful real
   journeys in an isolated environment. Distinguish static inspection, local tests,
   CI, host acceptance, deployed and production-verified. Investigate failed checks
   from evidence, fix the cause and rerun at the **new exact head**. Never dilute
   a gate, self-approve risk, fabricate screenshots or claim a check ran without proof.
   Use the [native shipping contract](references/native-shipping.md) before final review when observed host capabilities fit the authorization.
5. **Reconcile and review.** Before an authorized merge or release, invoke
   `release-readiness` to inspect the exact head, downstream workflow steps,
   skipped gates, generated routes, packaged downloads and host acceptance.
   For risky deployments, consult [production readiness](references/production-readiness.md).
   Check off only verified items; record the tested revision and evidence.
   At handoff or a material change, record the next action and any blocker.
   Reopen stale proof. Inspect the final diff, changed scope,
   CI and review threads; use an independent reviewer when risk warrants it.
   Classify blockers or deferrals; update the map or state `map unchanged`.
6. **Finish or hand off truthfully.** Merge, release, deploy or close issues only if
   authorized and the actual gates pass. Otherwise preserve work in a reviewable
   branch and put a precise next action, owner, blocker and proof gap in the PR.
   Recheck live state. Attach revised files by verified reference, not filename.
   Use `learning-loop` for repeatable lessons, not unresolved work.

## Recovery and limits

- Before triggering CI, reconcile existing runs for the current head. Reuse an
  applicable in-flight run; diagnose failures from logs or check billing, policy,
  permissions and scheduling if no jobs ran. Do independent work, wait on that
  named run, or checkpoint the blocker and pause. Retry only with new evidence
  or corrected inputs, not unchanged polling.
- Keep one writer on the PR branch. Isolate parallel changes and verify reports.
  Verify shared contracts and behavior after integrating their changes at the final head.
- This skill does not grant repository access, credentials, production privileges,
  autonomous background execution or permission to override the user's stop request.

## Final answer contract

Report changes and links, **actual** commands, environments and revisions verified,
risks, merge/install/deploy/release state, and the next unfinished action.
