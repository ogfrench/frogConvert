# PR progress and handover

The **PR description is the live execution and orchestration record** for that change. Issues own broader
outcomes, decisions and independent follow-up work. A separate plan file can hold longer
exploration, but must point to the PR; do not maintain two conflicting task checklists.

## Start

On a fresh conversation or host switch, use [recovery and host adapters](recovery.md) before selecting or changing a PR. A status request is read-only.

1. Read the issue, current branch, relevant code and tests, and existing PR, if any.
2. Break work into observable outcomes and proof tasks, not a long list of guessed edits.
   Keep the PR focused. Split independently shippable work into linked PRs.
3. Open a draft PR early when branch work is authorized. Populate and replace the PR
   template; do not leave empty task placeholders. Before a PR can be opened, record
   the checklist in a durable issue or plan, then move its active state into the PR.
4. Include applicable product-map and documentation maintenance in the same change.
5. List what is explicitly out of scope, so a reviewer can recognize scope creep.

## Working PR description

```md
## Current coordination
- State: [implemented / locally tested / CI green / host tested / deployed / released]
- Head: [full commit SHA]; last reconciled: [date and CI/review state]
- Current writer / tracker owner: [owner and authorized scope]
- Next: [one unblocked action, owner, dependency or waiting condition]
- Blockers / review / authorization: [unresolved work, required reviewer/decision]

## Outcome and scope
[Observable result, why, affected user journey and non-goals]

## Execution checklist
- [ ] Implement [specific outcome and owning path]
- [ ] Add [regression / negative-path] proof
- [ ] Run [real user journey or appropriate alternative]
- [ ] Reconcile affected Product Passport map (or state why unchanged)
- [ ] Check security/privacy, review threads and release gates

## Evidence
- Current: [command or journey, result, environment, exact revision and link]
- Failed / blocked / not run: [what, why, next action; never a pass]
- Host / UI / rollout: [actual evidence or explicit gap]
- Historical: [links to important superseded proof or decisions, if relevant]

## Handover (when changing writers)
- Outgoing writer stopped / incoming writer accepted: [verified state]
- Scope and stop condition: [limits, dependencies, recovery or rollback if relevant]
```

The template is a starting point, not a mandatory ritual for trivial changes. Keep
three to seven meaningful outcome/proof items when possible, and expand for risky work.

Put current coordination first: a new agent should be able to identify who is
responsible, what the next action is, what is blocked and where the evidence lives
without reading the whole discussion. The PR is a status snapshot, not an atomic
lock or a chronological diary.

## Checkpoint protocol

- After a meaningful step or before context changes, re-fetch live branch/PR head,
  diff, checks, open threads and relevant tracker. Compare against the checklist.
- Check a box only when its acceptance criterion is met and evidence is linked or
  located in the PR. Record exact command, outcome, environment and revision for
  verification. Separate source inspection from executing tests, and CI from host
  or production acceptance.
- A changed implementation or dependency can invalidate a previously checked
  verification box. Reopen the affected item until proof is rerun on the new head.
- Keep blocked/failed items unchecked, explain the cause and next action. If work
  is explicitly deferred, link a newly owning issue and say whether this blocks
  the PR. Never relabel an unresolved release blocker as a harmless follow-up.
- Replace stale status in place. Consolidate duplicate boxes and remove superseded
  progress entries from the active checklist after preserving significant decisions,
  failures and proof in linked comments, runs, artifacts or the project decision log.
  Label older evidence by revision and why it was superseded; never let a historical
  green result look like current proof. Do not delete, hide or resolve genuine review
  feedback merely to make the description shorter. Keep unresolved blockers visible.
- At handover, edit for legibility: current outcomes, owners, exact evidence, blockers
  and next action above historical detail. Link to evidence rather than pasting logs;
  use a collapsed history only when useful. Preserve enough durable evidence for
  rollback/accountability and avoid hard word limits or a second tracker.
- Do not overwrite another agent's newer PR description. Re-read and merge edits;
  in parallel work, choose one PR-status owner or partition PRs.
- Review feedback is work: link the thread, address it, update proof, then resolve
  the thread according to repository policy. Silence does not mean resolved.
- Before handover, do one fresh read of PR body, exact head, checks and open
  threads. Link any applicable in-flight run and state remaining costly checks and
  their authorization, so the next writer does not redispatch them. Report current
  state, not the last remembered green CI result.

## Worker updates and decisions

When delegation is useful, the executive remains the user's point of contact.
Workers report through the existing authorized task channel or PR, with a compact
update: task/owner, base SHA, writable scope, result status, commit or evidence,
blocker/question and next action. Keep confidential data in its owning project.
Only the designated tracker owner reconciles the authoritative checklist; a
worker report is a claim until its diff and proof have been inspected. If multiple
workers are actually active, record their disjoint writable scope, base revision,
owner, state and next handoff in a short table in the PR rather than copying all
reports into its body. A blocked or completed worker must not appear active.
Coordinate via comments or the authorized task channel, not competing PR edits.

Consolidate genuine decisions for the user, including recommendation, trade-off
and affected scope. Record the answer and date in the project-owned decision
record; link it from the PR where relevant. Do not copy the same state into a
second board or global memory. Workers cannot grant release authorization.

## Execution ownership

Use `delivery-loop` to execute scoped changes and diagnose CI. This reference
owns the single current PR status record and handover, not a second implementation
procedure.

## Closing

A PR is review-ready only when its included acceptance work is complete, evidence
is current, risks are explicit, and all actual repository gates are met. Checkboxes
are agent-maintained notes, not an enforcement mechanism. Required CI, protected
branches, independent review and human authorization remain separate controls.
No automatic merge, deploy, or issue closure is implied by a filled checklist.

## PR writer handoff

Record the current writer, authorized scope, head SHA, next action, stop condition,
and review/evidence owner in the PR. Before switching writers, finish or cancel
the previous writer's pending work and verify the remote head. If a managed PR
agent is watching, stop it and confirm it has ceased writing before editing.
Never push from a stale head, force-push over another writer, or assume a
comment is an atomic lock. If exclusive ownership cannot be established,
remain read-only. Reconcile approvals, checks and user evidence after a new push.
