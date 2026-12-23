---
name: best-practices
description: >-
  Learned practices for tests, data, security, UI, CI and agents.
  Use for domain changes or best-practice questions.
---

# Best practices

Practices that held up in real work, curated from dated learnings in
`ogfrench/fpe-agentic-workflow/learnings/`. Each one cites the learning it came from, by file
name. The topic files are generated; the source is `kb/practices/` in that repo. Read only
the topic you need:

<!-- kb:topics:begin -->
| Topic | Read it before |
| --- | --- |
| [testing.md](testing.md) | writing a test for a race, a browser flow or a flaky case; running a local stack or two suites |
| [data-and-concurrency.md](data-and-concurrency.md) | an ORM write, a counter, a claim, a hold, a cleanup job |
| [security.md](security.md) | an auth or ownership check, anything sent to a client, a security probe |
| [ui.md](ui.md) | a form field, a third-party widget, accessible names, restyling, many canvases |
| [git-and-ci.md](git-and-ci.md) | a push, a worktree, a CI failure or cost, a scanner version, a PR whose checks went missing |
| [agents-and-models.md](agents-and-models.md) | delegating to subagents or cheaper models, or planning new infrastructure |
<!-- kb:topics:end -->

If a topic file cannot be opened, do not retry or re-invoke this skill: use
`model-delegation` for agent and coordination questions, else answer from the
evidence at hand and say which topic was unavailable.

A practice here can be wrong for a given repo. Follow the repository's canonical agent instructions for project-specific constraints. To add or
change one, use the `learning-loop` skill: capture a learning first, then curate.
