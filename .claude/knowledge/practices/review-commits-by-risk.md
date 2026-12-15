---
id: review-commits-by-risk
type: practice
summary: Have a read-only reviewer check each non-trivial commit before it is pushed.
concern: agents
stack: [any]
severity: should
last_verified: 2026-10-11
status: active
derived_from: [2026-10-11-cheap-reviews-catch-real-bugs]
implemented_by: [plugins/agent-workflow/agents/cheap-reviewer.md]
---

Routine, bounded fixes follow the `model-delegation` risk gate. Otherwise review read-only on a
mid-size model: correctness and safety, `file:line`, a concrete scenario, a word cap. The
`cheap-reviewer` subagent does this. Verify each finding.
