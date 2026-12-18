---
name: delivery-loop
description: >-
  Deliver authorized coding tasks through tests and PR review, up to a verified handover.
---

# Delivery Loop

Own the authorized outcome through verified handover. Default to one agent and
existing tools. Never invent access, bypass controls or claim unfinished work is done.

## DUNE delivery invariant

Use the product-owned capability map, verify source/tests, follow paved paths,
add a focused regression and reconcile passport evidence. The PR is the only live
tracker. Path checks are not functionality; enforce architecture constraints only
for demonstrated failure modes.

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

1. **Orient.** Read objectives, permissions, source, tests, instructions and active
   work. Identify acceptance, scope, dependencies and gates. Code and behavior
   outrank docs but do not establish correctness.
2. **Plan proportionately.** Before substantive coding, use `test-strategy` to
   define acceptance, failure cases and independent proof. Record in the PR or
   durable plan. Routine changes need no separate plan unless required. See
   `session-continuity` for handovers.
3. **Implement deliberately.** Read owning code, dependencies and tests; fix root
   causes, add a focused regression and use the existing stack. Avoid unrelated
   refactors or framework changes. Look first for an existing repo solution,
   then a standard-library or platform feature, then an installed dependency.
   Add code or dependencies only when none fully solves the task. Before
   minimizing the diff, trace affected callers, exports, configs and fixtures;
   update the affected pieces together and keep required checks and safeguards.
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
   Use test-strategy's preflight and actions-cost's affected CI.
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
   Update the PR checklist; reopen items invalidated by later commits. Inspect the final diff, changed scope,
   CI and review threads; use an independent reviewer when risk warrants it.
   Classify findings as blockers or deferred; update affected map or state `map unchanged`.
6. **Finish or hand off truthfully.** Merge, release, deploy or close issues only if
   authorized and the actual gates pass. Otherwise preserve work in a reviewable
   branch and put a precise next action, owner, blocker and proof gap in the PR.
   Recheck live state before reporting completion. Use `learning-loop` to capture
   repeatable lessons, not to replace unresolved delivery work.

## Recovery and limits

- A run with zero jobs is not a test failure: inspect Actions billing, policy, permissions and scheduling first. A job that executed and failed requires its own logs and root-cause fix.
- If blocked, inspect logs and try a materially different diagnosis, not repeated
  identical retries. Continue independent safe tasks; surface a genuine access,
  decision or environment blocker with the smallest actionable next step.
- One executive owns the authoritative PR checklist; one writer owns the PR branch at a time. Parallel agents may implement
  isolated work, but their reports require verification before ticking acceptance.
  Verify shared contracts and behavior after integrating their changes at the final head.
- This skill does not grant repository access, credentials, production privileges,
  autonomous background execution or permission to override the user's stop request.

## Final answer contract

State the exact outcome and links; what was changed; which commands, environments and
revisions were **actually** verified; unresolved risks; whether code was merged,
installed, deployed or released; and the next step if anything is unfinished.
