Must rules from fpe-agentic-workflow. One line each; the rest is in .claude/knowledge/bundle.md,
and each card in .claude/knowledge/practices/<id>.md says why.
- claim-shared-work-atomically: When multiple actors can claim shared work or state, use one atomic operation.
- credential-is-not-authorization: A valid credential is not authorization.
- gate-push-on-exit-status: Push only after the gate's own exit status says green.
- names-are-private-data: In a public repo, names are private data.
- no-whole-row-writes: For shared persisted records, do not write an entire row from a stale read.
- one-client-payload-builder: For quizzes and assessments, use one client-payload builder that strips solutions for every type.
