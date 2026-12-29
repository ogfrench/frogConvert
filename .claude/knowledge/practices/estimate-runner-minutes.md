---
id: estimate-runner-minutes
type: practice
summary: Local preflight before paid final CI; estimate cost.
concern: ci
stack: [any]
severity: should
last_verified: 2026-12-28
status: active
derived_from: [2026-10-17-estimate-runner-minutes-before-merging-a-trigger, 2026-10-19-run-the-slow-ci-job-once-per-pr, 2026-10-25-one-release-pr-one-e2e-run, 2026-12-28-local-preflight-before-paid-ci]
implemented_by: [plugins/agent-workflow/skills/actions-cost]
---

Jobs x minutes x triggers. Authorized compatible local preflight; preserve exact-head required checks. One release PR; cheap pushes.
