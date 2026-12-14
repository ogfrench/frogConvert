---
name: release-readiness
description: >-
  Audit final-SHA merge, release sequencing, packaging and rollout readiness.
---

# Release Readiness

Own the release decision for the **exact final commit**, not the appearance of green checks.
Use `delivery-loop` for handover and scope freeze. Admit only evidenced candidate
blockers and required proof; defer other findings. No duplicate tracker.
Answer from the facts supplied first. Inspect live state only for an identified
target with a usable tool; otherwise decide HOLD, name the missing proof and stop.
Do not loop between skills or search for evidence you cannot reach.

## 1. Establish the release contract

Read the PR diff, target branch, version/tag rules, build and deploy configuration,
lockfiles, workflow triggers and conditions, packaging code, release manifests,
documentation and rollback path. Confirm authorization to merge/publish separately
from evidence it is safe. Record exact head, release version and frozen scope. Resolve overlapping PR ownership and dependency
order; verify migration, backup and rollback preconditions before merging.

Map required gates and their actual status: passed, failed, skipped, cancelled,
pending or not run. A green workflow with skipped visual/release jobs is **not**
equivalent to full acceptance. A successful preview build is not proof that
production-mode artifact verification passes.

## 2. Anticipate downstream failures before expensive runs

Read **every downstream step** of a failing workflow. Check actual generated
routes, DOM selectors, returned properties, URLs, paths, casing, workflow conditions,
artifacts and unbounded work. Distinguish application, test and environment
failures; reject tests that cannot detect regressions.

For generated artifacts, trace source -> generator -> output -> publisher.
Never remove a legitimate assertion or treat 404 as success: fix the production
path when missing, the test when its expectation is wrong, with a focused regression.
Run cheap route/manifest/selector smoke checks and test-strategy's copy-change
preflight **before** a long build; avoid identical reruns without a new hypothesis.

## 3. Verify packages and immutable release assets

Use pinned runtime and clean lockfile dependencies. Build from final source;
inspect manifests, skills, entry points, host instructions and downloads.
Compare versioned and latest aliases and verify content digests. Never repin
published immutable assets or bypass checksum guards to make CI green.
For an unreleased candidate, repin only with the repository's authorized
procedure and verify a subsequent clean production-mode build.

### Release-asset closure (mandatory)

Build a **delivery inventory** from promised downloads and prior release assets:
filename, version, source commit, generator, workflow trigger, attachment step,
checksum and privacy scope. An Actions `upload-artifact` preview is **not** a GitHub Release asset.
A `gh release create` without ZIP paths is a **notes-only release**, even with green CI.

Trace trigger -> build -> validate -> upload; fail if required files or checksums
are absent. Enforce release-tag/commit parity and regressions for missing asset,
stale version/commit, bad checksum, and privacy scope. Build all required files
before publishing, attach together, and never overwrite published immutable ZIPs.
Keep restricted data and credentials behind their existing authorization gates.

Use the [persistent delivery and exact-byte retrieval contract](references/persistent-delivery.md)
for release retrieval, retention, withdrawal and host-transfer acceptance.
After publication, download and verify asset checksums. Release publication does not update accounts.
For overlay installs,
diff old/new file inventories, explicitly delete obsolete files and verify the
resulting manifest and inventory. Host behavior requires separate proof.
Mark a release **incomplete** if promised assets are missing despite green CI.

## 4. Prove behavior, not just compilation

Run proportionate unit/integration tests and real user journeys in the target
host or representative browser. Check desktop/mobile, negative paths, links,
search and controls, visual geometry, browser errors and downloadable outputs
as relevant. Capture authentic evidence and inspect it; static geometry checks
do not replace visual inspection. Record what was actually tested, with SHA,
environment, artifact and workflow links. A failed or cancelled check stays open
until rerun successfully at the final SHA.

## 5. Final merge and post-release gate

Reinspect the final diff, release notes, version/tag alignment, security exposure,
temporary workflows, credentials, generated files and CI permissions. Confirm
required checks and reviews on the final SHA. Merge only when authorized and
the actual gates pass; never infer merge from a request or CI success.
Verify the merge SHA, tag/release, deployment, downloads, installed plugin
versions and rollback availability separately. If host access is missing,
leave a precise blocked handover rather than claiming completion.

For consequential changes use [production readiness](../delivery-loop/references/production-readiness.md).

## Failure-chain discipline

When any gate fails:
1. Capture the exact error and classify source, test, packaging, infrastructure
   or permissions; avoid guessing from a spinner or cancelled run.
2. Inspect remaining steps for independent deterministic failures **before rerun**.
3. Repair root cause with a regression, verify cheaply first, then rerun the
   smallest meaningful workflow at the new SHA.
4. Update the PR's single authoritative checklist with observed proof and gaps.

## Output contract

Report: exact head/merge/release SHA; version; pass/fail/skipped/pending gates;
source and artifact evidence; root cause and downstream risks; actions performed;
merge, release, deployment and installation status as distinct facts.
State the blocking next action plainly. Do not claim tests, screenshots,
published assets or deployment were verified unless they were.
