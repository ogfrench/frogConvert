---
name: session-continuity
description: >-
  Resume, checkpoint, handover and status across chats, compactions and coding hosts.
---

# Session continuity

Conversation summaries can lose detail. Keep decisions and progress in durable records and verify live state before resuming.

## Cross-session entrypoints

These are natural-language intents, not promises of installed slash commands or
background hooks. Route explicit requests and fresh sessions continuing known
repository work through [recovery and host adapters](references/recovery.md).

| Intent | Action |
| --- | --- |
| Resume | Discover the relevant task, reconcile live state, continue only the next authorized action |
| Checkpoint | Persist a meaningful step and its evidence in the owning tracker |
| Handover | Checkpoint, record the writer and stop condition, then stop writing before transfer |
| Status | Read-only discovery and reconciliation; never modify a tracker or code |

**Verify writer ownership before any write.** Commit authorship, a request to
resume and tool permission do not establish ownership. If another writer is
active or handoff is unconfirmed, report stale proof and blockers in the reply
only. Wait for verified transfer before editing files, reopening checklist items
or posting tracker comments.

A fresh conversation has no reliable prior session state. The repository, PR,
issue or plan supplies it. Do not require a pasted transcript; do not load unrelated
repositories or start a recovery scan for an unrelated task.

## Where state lives

Put each kind of state in the one place built for it, at the moment it changes:

| State | Durable home |
| --- | --- |
| The plan for the current step | a plan file, one per step |
| What is done, what is next, what waits on whom | the live PR description checklist; an issue or plan file before a PR exists |
| A decision and its reason | the project's decision log, with the user's words and the date |
| A rule that keeps holding | the project's canonical `AGENTS.md` or `CLAUDE.md` |
| What changed | the changelog and the commit messages |
| Work in progress | a commit on a pushed branch, not a dirty tree |
| Where things are | canonical repository instructions or the tracker: worktree paths, branches, checks |
| Derived artifacts | source revision, approved exceptions, output checks; preserve the last accepted version |

The PR description is the shared execution and orchestration record. Issues own scope and
follow-ups, not duplicate status. Keep current head, writer, next action, blockers and
proof legible; replace stale status at checkpoints and preserve historical evidence by link.

## PR-first execution checklist

1. For substantive or multi-step repository work, list outcomes and proof as
   checkboxes. Use a durable issue or plan until a PR opens; then keep the PR
   description authoritative. Routine changes need no separate planning artifact
   unless required; update an existing PR when affected.
2. Check an item only when evidence proves its acceptance criterion. Record
   the command, result, runtime and revision. Failed, blocked or unrun checks
   remain open; a commit, CI status or exported file alone may not prove
   actual consumer behavior.
3. After meaningful steps and context changes, re-read the branch, PR head,
   checks and review threads; update the checklist. Reopen verification made
   stale by later edits.
4. Before handover, record exact head, completed work, testing, deployment,
   unresolved reviews, risks, decisions, owner and next step in the PR. Include
   recovery or rollback steps and explicit stop conditions for release handovers.
5. Before review or merge, reconcile every required gate; defer only explicitly
   to a linked owning issue, never silently discard an open release blocker.

Use [before/after proof](references/before-after-proof.md) to preserve the
baseline, working scratchpad, comparable results and exact revision across
interruptions.

See [PR progress and handover](references/pr-progress.md) for examples and
multi-agent edits. A checklist never grants merge or deploy authority.

## Coordinate with Delivery Loop

Use `delivery-loop` for active implementation and CI repair. This skill owns
durable PR progress, review checkpoints and precise handovers.

## Decisions and check-ins

Preserve dated decisions, explicit authorization scope and standalone check-ins.
Reconcile native completion events only where supported. For a long-running local job,
record its reproducible identity, logs, limits and recovery state; see
[recovery details](references/recovery.md#long-running-local-jobs).

## After a compaction or fresh session

1. If a summary exists, read its pending list and any retained verbatim turns. Otherwise
   discover the task using the recovery protocol. Something called pending may already be done.
2. Check live state before acting: local Git state where accessible, remote branch and
   PR head, checks, reviews and tracker. The summary is a claim, like an agent's report.
3. Keep discovery read-only while ownership is unresolved. Report stale proof
   and missing evidence in the reply. Once ownership is verified, reconcile the
   tracker with live evidence and continue the next authorized step.

At every checkpoint reconcile plan, evidence, contradictions and unresolved work using [recovery details](references/recovery.md).

## Before a compaction or a long pause

Save the work in an authorized branch or durable local file, tick the tracker,
update the plan, and record open questions. Commit and push only when authorized,
with applicable checks and repository rules satisfied. The summary can then
point at those records rather than carry them.

## Do not

- Keep a to-do list only in the conversation or a scratch folder. The next session cannot
  see either.
- Trust a remembered commit, count or test result after a summary. Fetch it.
- Re-ask a question the record already answers. Read the decision log first.
