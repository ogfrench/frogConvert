# GitHub Actions cost audit: implementation reference

Use this only after reading the workflows and status requirements of the target repo.

## Audit commands

```sh
gh workflow list
gh run list --limit 40 --json databaseId,event,conclusion,workflowName,createdAt,headBranch
gh run view RUN_ID --json jobs
gh api repos/OWNER/REPO/actions/workflows --paginate
gh api repos/OWNER/REPO/rulesets --paginate
```

Inspect the last representative 30 days. Count pushes to active PRs, PR openings,
merges, scheduled runs, manual re-runs, matrix cells, and failures. Compare jobs
rather than workflow elapsed time: parallel jobs bill in parallel.

For each workflow record:

| Workflow | Event + filter | Purpose | Runner | Jobs / matrix | Minutes per job | Runs / month | Required? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Example lint | PR and default-branch push | validate | Ubuntu | 1 | 6 | 30 + 8 merges | yes |

**Formula (per-job rounding up; reconcile against the usage report):** sum over runner jobs of `ceil(elapsed_minutes) × unit_rate`, subject to
the account's included usage and the runner's eligibility. Multiple jobs in one
workflow are summed. An estimate of saving from removing a duplicate push:
`merges/month × sum(ceil(minutes/job) × rate)` if every merge used to trigger it.
Report runner-minutes separately from dollar spend; included allowances and
matrix runner pricing can change the actual bill. Scheduled jobs are additive.
Compare against billing's measured usage when available.

## Separate validation from delivery

Optional validation-only workflow (not a required check context):

```yaml
name: Frontend checks
on:
  pull_request:
    paths:
      - "frontend/**"
      - ".github/workflows/frontend.yml"
  workflow_dispatch:

jobs:
  frontend:
    runs-on: ubuntu-latest
    timeout-minutes: 12
    steps:
      - uses: actions/checkout@v4
      # validated check steps
```

A publishing workflow may *still* need `push` on the default branch:

```yaml
name: Publish image
on:
  push:
    branches: [main]
    paths:
      - "backend/**"
      - ".github/workflows/publish.yml"
  workflow_dispatch:
# Build the release once and publish the tested artifact.
```

Do not blindly convert an existing workflow with both PR validation and release
publishing into the first example; isolate publishing into a separate job or
workflow and keep its post-merge trigger. Check whether it publishes on tags,
uses OIDC permissions, or runs database migrations.

## Latest-commit checks, paths, and safety

1. Configure repository branch rules to require a PR and matching CI checks,
   prevent bypass/direct pushes, and require checks against a current base when
   useful. A green PR is not proof that arbitrary post-merge changes are safe.
2. GitHub normally validates `refs/pull/<number>/merge`. For merge queues, add:
   `merge_group: { types: [checks_requested] }` to required workflows. Check
   plan support first. Do not globally gate every job to `pull_request`,
   or the merge-group checks will be missing.
3. A workflow skipped by `on.pull_request.paths` may leave a required check
   Pending. To make it stable, remove workflow-level paths for that required
   context, add a cheap job that always reports, and condition expensive steps
   on a trusted diff of the appropriate base. Verify PR events and fork tokens.
4. Use path filters only after auditing scripts that depend on seemingly
   unrelated inputs (Dockerfiles, locks, shared packages, config, and CI files).
5. Protect direct pushes before switching checks to PR-only. If permissions
   prevent inspecting branch protections, label this a blocker instead of
   assuming a PR requirement exists.

## Cancellation without lost coverage

For quick, fully supersedable PR validation:

```yaml
concurrency:
  group: "${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}"
  cancel-in-progress: "${{ github.event_name == 'pull_request' }}"
```

Use a different group for slow, manually or label-triggered one-shot tests.
Do **not** let a `labeled` event that skips its job cancel a running suite.
Deployment, image push, scheduled maintenance and database migration generally
need their own serial, noncanceling groups. Verify status contexts after canceled
runs before enabling required checks. Audit whether unrelated label events start
a required workflow or replace its accepted status. If no intended consumer uses
labels, remove that event from the workflow; otherwise isolate intended label
triggers and preserve their required or optional checks. Test draft, ready, synchronize,
related/unrelated labels, stale and cancelled events before enforcing the change.

For expensive optional E2E, consider `pull_request` events
`[opened, ready_for_review, labeled]` plus a strict job `if:` for not-draft,
ready or a specific label. A later push invalidates earlier results, so if E2E
is required, trigger again on the latest head or use merge-queue verification.

## Conditional execution and sharding

- Use a cheap, always-started classifier and stable required aggregate check. Trace
  transitive inputs (shared code, lockfiles, generated assets, workflow changes,
  renamed/deleted files). Unknown diff, missing output or classifier failure must
  run the full relevant suite or block; never treat uncertainty as prose-only.
- The aggregate must reject failed, cancelled, unexpectedly skipped or missing
  required jobs; permit skips only for explicit, proven out-of-scope work. Test
  both the skip case and shared-input/unknown cases before changing enforcement.
  When a gate mirrors workflow path filters, test parity against the actual
  declarations and cover shared inputs and rename/delete cases.
- If fast iteration is dominated by a few slow tests, measure individual durations
  and move only proven slow files into the existing exhaustive complement. Compare
  baseline and candidate test inventory, require disjoint fast/slow sets whose union
  equals the full suite (including separate required shards), and check actual
  enumeration and unexpected skips. Measure equivalent fast and final runs; faster
  draft feedback must not reduce final coverage.
- Shard a measured bottleneck by stable test IDs or historical durations. Verify
  all expected tests appear exactly once, nonempty shards and unique result names;
  use fail-fast deliberately and require every expected shard at the final SHA.
- Compare 1, 2, 4 shards using setup, artifact download, test, teardown and upload
  time. Choose the smallest matrix meeting a stated latency target and spend
  budget. Compare the longest sibling job: reduce shards when their speed no
  longer shortens the critical path. Parallelism may increase billed minutes; count
  repeated setup and per-job rounding. Build once where outputs are identical;
  do not share across incompatible platforms or trust boundaries. Verify artifact
  revision and integrity. Measure after rollout and revert if cost/coverage worsens.
- Prefer affected tests during development, complete required acceptance at the
  frozen candidate. Do not batch unrelated changes merely to amortize CI.

## Affected-component policy

1. Derive a component-to-check map from actual imports, build inputs, file reads,
   workspace dependencies, manifests, deployment contracts and tests. Include
   dynamic paths, schemas, configuration, lockfiles, runtime versions, generated
   inputs and all transitive consumers. Do not equate folder ownership with
   independence. Keep the map next to the existing CI selector and test it.
2. Use the exact validated revision and an unambiguous diff base. When using Git,
   read NUL-delimited paths (`git diff --name-only --no-renames -z BASE HEAD --`);
   do not trim paths or split on lines. Include both sides of renames/deletions.
   Unknown inputs, invalid history, unreadable filenames, selector or workflow
   edits and incomplete diffs must expand validation or block. Emit reasons.
3. Treat the policy, aggregate gate and workflow as security-sensitive. A PR
   must not certify its own narrower mandatory coverage merely by editing these
   files; require the full relevant checks and trusted review. Do not execute
   untrusted PR code with elevated credentials. Protect policy via repository
   rules and reviewed workflow ownership where supported.
4. Distinguish candidate selection (shadow reporting) from enforced selection.
   For a new mandatory skip boundary, inspect actual consumers and test the
   selector against isolated, shared, unknown, renamed and policy changes.
   Compare against existing acceptance on representative changes; exercise a
   regression that the omitted or retained suite is supposed to detect. Keep
   the existing full path as the fallback. Shadow need not duplicate builds.
5. Where a complementary check can reuse prior evidence, require the exact
   accepted input/revision, compatible environment, successful named check
   (not merely a green workflow), and explicit proof that intervening changes
   cannot affect it. A skip, missing or canceled run is not prior evidence.
   If reuse cannot be established, execute the check. Manual full-validation
   requests and mandated final release checks must not inherit stale skips.
6. Apply low-risk improvements immediately: isolate unrelated label events from
   explicit test requests; cache only necessary dependency downloads; avoid
   downloading restricted source assets for synthetic-only jobs when checkout
   exclusions and fixtures are verified; reuse already-built artifacts rather
   than rebuilding identical bytes. Keep publication, security scans and
   required final acceptance intact.
7. Record the PR/commit, changed policy, representative runner-minutes, focused
   test results, actual skipped/ran checks and rollback. Avoid duplicate
   trackers or expensive benchmark suites unless the selection risk warrants
   them. Missing billing data limits savings estimates, not safe implementation.

## Cache, timeout, matrix, and artifact checklist

- Profile each job step and find CPU work versus idle polling/retries. A paid
  runner sleeping while other checks finish wastes compute. Prefer native `needs`
  dependencies in the same workflow or reviewed reusable jobs; use a final
  fail-closed aggregate on all applicable results, starting only when dependencies
  finish. Preserve final SHA, trigger identity, trust and independent checks; do not
  replace polling with privileged cross-workflow triggers without security review.
  Reduce repeated dependency installs and key caches to lockfiles.
- Matrix cost is the **sum of all matrix jobs**. Assess architectures/versions
  that genuinely need per-PR coverage versus a slower scheduled/on-demand pass.
- Share built output via uploaded artifacts; keep build and publish permissions
  separate. Artifact integrity and trusted workflow boundaries matter.
- Use immutable/pinned third-party Actions where appropriate; use least-privilege
  `permissions:`, especially with untrusted PRs. Avoid executing PR code with
  secrets in `pull_request_target`.
- Apply `timeout-minutes` based on observed runtime plus headroom. Set artifact
  `retention-days` appropriate to debugging needs and storage costs. Published
  deliverables belong in durable, versioned release storage, not expiring CI
  artifacts. Retrieve the exact published bytes; when direct host retrieval is
  unavailable, use a short-lived authorized transfer, not a rebuild or blanket
  retention increase.
- Do not assume self-hosting is cheaper: count VM hours, network, security and
  operations. Distinguish hosted builds from hosting provider deploy fees.

## Account usage and budget review

- Review the repo owner account's Actions billing page, not just the PR author's.
- GitHub Settings > Billing and licensing > Budgets and alerts: view current
  included quota, metered usage, Actions budget, and threshold emails.
- Understand the difference between threshold alerts and enforcing a hard stop.
  Alerts do not necessarily halt usage; a hard stop can prevent necessary CI.
- Storage usage (cache, artifacts and packages), larger runners, and provider
  deployment/build pricing can be separate from standard included runner minutes.
- Record a baseline and compare after the next few merges. Don't give a precise
  savings number without run frequency and actual durations.

## Diagnosing runner and infrastructure failures

- A job that fails immediately without runner, steps or downloadable logs might be
  blocked by billing, spending limits, runner availability, repository policy or
  GitHub infrastructure. Inspect the run conclusion, job steps, logs, GitHub
  status and account billing. **Never claim billing is proven without evidence.**
- Do not push code fixes or start repeated reruns while the infrastructure block
  persists. After the owner confirms recovery, retry **only failed jobs** once on
  the existing run; inspect the result and solve any real failure before retrying.
- Before each substantial change, estimate runner-minutes. If the change is
  likely to consume more than about an hour, flag its budget impact before merging.

## Local-first preflight

Use an available, authorized workstation for reproducible validation before a paid
hosted run. Run the existing repository commands; do not install a second CI system
or create a persistent runner just to save minutes.

1. **Map the jobs.** Read the actual workflow and branch rules. Classify each job:
   local equivalent (builds, lint, unit, browser, packaging, scans when the same
   trusted tools are available), local partial proof (OS, browser, runtime or
   fixture differs), or hosted-required (required status, provider permissions,
   hosted deployment, release, OIDC or cross-platform acceptance).
2. **Freeze the inputs.** Record the candidate HEAD, base SHA and tested merge
   tree or exact source diff. Use an isolated checkout outside cloud-synced roots,
   the workflow's OS and architecture, pinned tool/runtime versions, lockfiles
   and dependency hashes, exact commands, flags, environment and fixtures where
   compatible. Use synthetic/test credentials and isolated ports/data. Do not
   import production credentials, simulate GitHub event attestations or run
   publishing/migration jobs as a local test.
3. **Run before pushing.** Execute affected checks while iterating, then the
   applicable complete locally reproducible suite before the final hosted gate.
   Identify parity gaps explicitly. Record command start/end, exit codes, test
   counts, failures/skips, sanitized logs and artifact hashes with the revision.
   Recheck that the tested source is unchanged. A local equivalent is evidence
   of behavior only; never forge or substitute a required status check. Keep
   required security, deployment, release and platform checks on their actual
   exact-head path. An unavailable or incompatible local host is a proof gap,
   not a reason to bypass enforcement.
4. **Protect the host.** No persistent self-hosted runner on a personal workstation
   that can receive an untrusted PR or fork job. Run only authorized, reviewed
   source in an isolated workspace with scoped filesystem/network access and
   no reusable release credentials. Never test unknown workflows with secrets
   or elevated permissions. A disposable runner on a separately isolated
   environment with constrained trust, credentials and explicit approval is a
   different deployment decision, not a prerequisite for local preflight.
   Bound concurrency, disk use, memory, CPU/GPU and job duration; avoid starving
   the owner or concurrent work. Use an existing native scheduler only when
   authorized; preserve checkpoints and prevent duplicate jobs.
5. **Measure.** Compare like-for-like suites at exact revisions. Record local
   completion and queue/setup time, failures and reruns, electricity and
   operations cost where known, hosted runner-minutes avoided, and actual billed
   spend when available. Do not assume local compute is free. Remove duplicate
   or optional hosted work only after measuring and reviewing policy changes;
   keep the minimal required hosted gate. Report unknown billing or parity,
   not invented savings.

A concise job ledger suffices:

| Job | Exact local command + inputs | Local evidence / limits | Required hosted check | Measured time/cost |
| --- | --- | --- | --- | --- |
| Browser regression | Existing suite, pinned browser | Passed on named revision and OS | Preserve exact-head required check | Local elapsed; prior runner-minutes |
| Publish artifact | Not run locally | Candidate integrity only | Authorized hosted publishing | Actual release-run usage |

## Fixed-budget final-commit verification

- Batch changes and run available local checks first. Avoid full browser E2E
  for intermediate commits; use focused E2E during iteration.
- When full E2E is a required merge gate, run the **complete suite on the exact
  final PR head SHA**. A targeted subset does not certify a full suite.
- New commits invalidate head-specific checks. Before dispatching, inspect the
  existing run for the current SHA, event and scope. Wait for applicable in-flight
  checks; do not rerun an unchanged failure. Verify actual successful check
  conclusions, reviews and mergeability before merging.
- Monitoring and status polling must be read-only. Do not trigger workflows,
  make commits or merge from monitoring without authorization.
- Never drop mandatory test, security or release gates to save minutes.

## Official references (verify current figures)

- https://docs.github.com/en/billing/concepts/product-billing/github-actions
- https://docs.github.com/en/billing/how-tos/set-up-budgets
- https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
- https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets

For native PR agents, include model usage, reviewer rounds, additional CI runs,
human intervention and recovery in the cost of an accepted PR. Managed review
and remediation may have separate usage budgets; verify the actual organization
settings, set explicit limits before activation, and stop the agent when limits
or scope are exceeded. Observe mode is not necessarily free. Do not enable
billable repository services or change a budget without authorization.
