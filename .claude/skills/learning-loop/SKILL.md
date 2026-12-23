---
name: learning-loop
description: >-
  Capture and promote reusable lessons into skills and best practices. Use
  after bugs, tool quirks, corrections and milestones, or when asked to
  remember a lesson, make a skill, promote a learning or harvest learnings.
---

# Learning loop

```
learning (raw) -> practice (curated) -> promoted (skill, agent, hook, command, plugin...) -> retired
```

In `ogfrench/fpe-agentic-workflow`, raw notes live in `learnings/`, curated practices in
`best-practices`, and the promotion ladder in canonical agent instructions. **Public repo privacy rule:** no client names or real
brands, nothing from a private repo (not even its name), no employer-confidential work, no
secrets, hostnames, IPs, emails or people. Write the lesson so it stands on its own. In a
private repo, `source` is "a private project" and the evidence names no file, commit or
issue from it.

## Feedback-driven improvement

For recurring human corrections, use the
[feedback-driven improvement procedure](references/feedback-driven-improvement.md):
verify untrusted feedback, prefer principles with reasons, benchmark real tasks,
measure quality and cost, and propose focused, human-reviewed skill changes.
Do not silently collect private data or rewrite skills.

## Capture, from any repo

**Promotion bias:** fix recurring errors with code, a regression or a reliable guard
before adding prose. Extend existing guidance before creating another document.
A user-specified code-style default is policy, not empirical defect evidence.

**Abstract before promoting:** name the invariant across source, transformation
and output. Extend an existing owning skill and its regressions when possible; add a
specialist only for distinct recurring tasks with routing evidence.

**Worth a learning:** costly errors, classes of bugs, tool quirks, user corrections,
and disproved assumptions. Keep repo-specific facts in canonical project instructions; do not duplicate practices.

1. Write it with the template in `learnings/README.md`: a one-line lesson, then What
   happened, Why, Do instead, Evidence. One idea per file, `status: raw`. In the repo,
   `node scripts/kb-new.mjs learning <slug>` creates the file; `node --test` rejects it
   until every `TODO` is written.
2. **Where:**
   - If the lesson cannot be told without a client, a private repo or a person, it is
     private. Write it to the user's private notes repo if one is attached to the session
     (same template), else to the current repo's canonical agent instructions if it only holds there, else
     ask the user. It never goes to `fpe-agentic-workflow` until it is rewritten without names.
   - If `fpe-agentic-workflow` is cloned or can be attached to the session, run
     `git config core.hooksPath .githooks` in it, add `learnings/YYYY-MM-DD-slug.md`,
     run `node --test` and `node scripts/check-public.mjs`, commit on a branch and open a
     pull request titled "Learning: <the lesson>". Never push to `main`.
   - If it cannot be attached, append the same text to `.claude/learnings-inbox.md` in
     the current repo, and tell the user it is waiting to be harvested.
3. Say in one line what was captured, and where.

## Curate, in fpe-agentic-workflow

1. Look for a practice it extends: `grep -i <term> kb/index.jsonl`. Extend that node, add the
   learning to its `derived_from`, and bump `last_verified`. No near-duplicates.
2. Otherwise add `kb/practices/<id>.md`. Copy a neighbor: `summary` (one line, max 140 chars),
   `concern` and `stack` from `kb/_vocab.json` (`any` unless the lesson holds on one stack
   alone), `severity` (`must`, `should`, `tip`), `derived_from`,
   then the reason as the body. Keep the card under 150 tokens.
3. Run `node scripts/build-kb.mjs`. It rewrites the topic files, bundles and index. Never edit those.
4. Set the learning to `status: practice` with the topic file in `promoted_to`.

## Evaluate and prune before promotion

Before adding a skill or subagent, test positive, negative and ambiguous
routing cases plus a regression task. Compare real outcomes against the
component-disabled baseline; static checks cannot prove model behavior.
Keep reviewers or subagents only when measured benefits justify them.

Replay consequential incidents using the [feedback-driven improvement procedure](references/feedback-driven-improvement.md).

## Promote

Use the ladder in the repo's canonical agent instructions, and pick the lightest form that works:

- **Skill:** a procedure with steps, triggered by a kind of task.
- **Hook:** must always hold, and a script can check it.
- **Subagent:** a recurring delegated role with its own prompt and model.
- **Slash command:** a recurring prompt started by name.
- **Plugin:** two or more related pieces, enabled as a unit.
- **MCP server:** needs a live outside system.

Then add the files where the README's Layout table says, and a node in `kb/tools/` for a new
skill, agent, plugin or MCP server. Update the plugin's `plugin.json`,
`.claude-plugin/marketplace.json` and the README's Plugins table if a plugin is new. Set the
learning to `status: promoted` and list every path in `promoted_to`. Check with
`node --test` and applicable package validation before opening the PR; for a Claude plugin, run `claude plugin validate . --strict` where that host is available.

## Harvest

For each repo in `repos.local.txt` (on the laptop, never committed), read its
`.claude/learnings-inbox.md` (a shallow clone, or the GitHub API). An inbox in a private repo
is written freely, so scrub every entry for the public repo before it becomes a learning
here: no names, no paths, no quotes. Run `node scripts/check-public.mjs` before committing,
then empty that inbox with a commit in its repo.

## Retire

After material model or host upgrades, reassess existing guidance against native
behavior using the [retirement procedure](references/feedback-driven-improvement.md#retire-redundant-guidance).
Keep mandatory safeguards. An obsolete practice gets `status: retired` (`stale`
while unverified), dropping it from bundles on rebuild; retain the learning and reason.
