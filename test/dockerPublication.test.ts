// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(resolve(process.cwd(), ".github/workflows/docker.yml"), "utf8");
const ciWorkflow = readFileSync(resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
const electronWorkflow = readFileSync(resolve(process.cwd(), ".github/workflows/electron.yml"), "utf8");
const sha = "a".repeat(40);
const other = "b".repeat(40);
const digest = "sha256:" + "1".repeat(64);
const different = "sha256:" + "2".repeat(64);

function script(name: string): string {
  const lines = (name === "Classify exact master push for Docker" ? ciWorkflow : name === "CI passed on this commit" ? electronWorkflow : workflow).split("\n");
  const marker = lines.findIndex((line) => line.trim().replace(/^- /, "") === "name: " + name);
  if (marker < 0) throw new Error("Missing step: " + name);
  const start = lines.findIndex((line, i) => i > marker && line.trim() === "run: |");
  if (start < 0) throw new Error("Missing script: " + name);
  const indentation = lines[start + 1].match(/^ */)![0];
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && !line.startsWith(indentation)) break;
    body.push(line.slice(indentation.length));
  }
  return body.join("\n");
}

type Case = [string, Record<string, string>, boolean];
const base = {
  PATH: process.env.PATH || "/usr/bin:/bin",
  GITHUB_REPOSITORY: "ogfrench/frogConvert",
  GITHUB_REPOSITORY_ID: "1167566309",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/master",
  SOURCE_SHA: sha,
  SHA: sha,
  MASTER: sha,
  OTHER: other,
  TAGOBJ: "c".repeat(40),
  RUN_REPO: "ogfrench/frogConvert",
  RUN_CONCLUSION: "success",
  RUN_EVENT: "workflow_dispatch",
  RUN_NAME: "Build Electron Distributions",
  RUN_BRANCH: "master",
  RUN_ID: "456",
  RUN_ATTEMPT: "1",
  GITHUB_SHA: sha,
  BEFORE: other,
  AFTER: sha,
  GITHUB_OUTPUT: "/dev/stdout",
  CASE: "valid",
  PROMOTED: "no",
  ALIAS: "v3.5.13",
  SOURCE_DIGEST: digest,
  IMAGE: "ghcr.io/ogfrench/frogconvert",
  IMAGE_RUN_ID: "123",
  NEXT_RUNS: "",
};

function execute(name: string, mock: string, env: Record<string, string>, allowed: boolean, cwd?: string) {
  const r = spawnSync("bash", ["--noprofile", "--norc", "-ec", "exec 3> >(cat); export GITHUB_OUTPUT=/dev/fd/3\n" + mock + "\n" + script(name)], {
    env: { ...base, ...env },
    encoding: "utf8",
    cwd,
    timeout: 5000,
  });
  expect(r.error).toBeUndefined();
  expect(r.status === 0, r.stderr || r.stdout).toBe(allowed);
  return r.stdout;
}

const preflightMock = String.raw`gh() {
  if [[ "$1" == release ]]; then
    [[ "$CASE" == draft ]] && { echo "true v3.5.13"; return; }
    echo "false v3.5.13"; return
  fi
  if [[ "$2" == --paginate ]]; then printf "%s\n" "$CI_JOBS"; return; fi
  case "$2" in
    */git/ref/heads/master) [[ "$CASE" == api_error ]] && return 1; echo "$MASTER" ;;
    */compare/*) [[ "$CASE" == diverged ]] && { echo "$OTHER"; return; }; echo "$SOURCE_SHA" ;;
    */contents/package.json*) if [[ "$CASE" == bad_version ]]; then printf '%s' '{"version":"latest"}' | base64; else printf '%s' '{"version":"3.5.13"}' | base64; fi ;;
    */git/ref/tags/*) if [[ "$CASE" == moved ]]; then echo "commit $OTHER"; elif [[ "$CASE" == annotated ]]; then echo "tag $TAGOBJ"; else echo "commit $SOURCE_SHA"; fi ;;
    */git/tags/*) echo "commit $SOURCE_SHA" ;;
    */actions/workflows/ci.yml) echo 789 ;;
    */actions/runs/456) printf "%s\n" "$CI_RUN" ;;
    */actions/workflows/ci.yml/runs*) 
      if [[ "$CASE" == ci_missing ]]; then echo '{"workflow_runs":[]}'; return; fi
      jq -c --arg case "$CASE" --arg other "$OTHER" '
        (if $case == "ci_fail" then .conclusion = "failure"
         elif $case == "wrong_ci" then .head_sha = $other
         elif $case == "pr_ci" then .event = "pull_request"
         elif $case == "ci_unfinished" then .status = "in_progress" | .conclusion = null
         else . end) | {workflow_runs:[.]}' <<< "$CI_RUN" ;;
    *) return 1 ;;
  esac
}
sleep() { :; }
`;

const release = { GITHUB_EVENT_NAME: "workflow_run", MASTER: other };
const sourceCases: Case[] = [
  ["direct push cannot publish", { GITHUB_EVENT_NAME: "push" }, false],
  ["manual master green", { GITHUB_EVENT_NAME: "workflow_dispatch" }, true],
  ["manual feature", { GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/feature" }, false],
  ["stale master", { MASTER: other }, false],
  ["other branch", { GITHUB_REF: "refs/heads/feature" }, false],
  ["untrusted tag push", { GITHUB_REF: "refs/tags/v3.5.13" }, false],
  ["foreign repository", { GITHUB_REPOSITORY: "fork/frogConvert" }, false],
  ["CI failure", { CASE: "ci_fail" }, false],
  ["CI not found", { CASE: "ci_missing" }, false],
  ["CI SHA mismatch", { CASE: "wrong_ci" }, false],
  ["PR CI cannot certify publish", { CASE: "pr_ci" }, false],
  ["CI never green", { CASE: "ci_unfinished" }, false],
  ["API failure", { CASE: "api_error" }, false],
  ["release green", release, true],
  ["annotated tag green", { ...release, CASE: "annotated" }, true],
  ["foreign upstream repository", { ...release, RUN_REPO: "other/repo" }, false],
  ["wrong upstream event", { ...release, RUN_EVENT: "pull_request" }, false],
  ["upstream failure", { ...release, RUN_CONCLUSION: "failure" }, false],
  ["diverged source", { ...release, CASE: "diverged" }, false],
  ["draft release", { ...release, CASE: "draft" }, false],
  ["bad version", { ...release, CASE: "bad_version" }, false],
  ["moved tag", { ...release, CASE: "moved" }, false],
];

const ciRun = { id: 456, workflow_id: 789, name: "CI", path: ".github/workflows/ci.yml", run_attempt: 1, head_sha: sha, head_branch: "master", event: "push", status: "completed", conclusion: "success", repository: { id: 1167566309 }, head_repository: { id: 1167566309 } };
const ciJob = { name: "build", conclusion: "success", status: "completed", head_sha: sha, run_id: 456, run_attempt: 1, steps: [{ name: "Docker publication scope approved", status: "completed", conclusion: "success" }] };
const ciEvent = { GITHUB_EVENT_NAME: "workflow_run", RUN_NAME: "CI", RUN_EVENT: "push" };
const otherJobs = ["verify", "nginx", "xlsx-provenance"].map(name => ({ ...ciJob, name, steps: [] }));
const fullJobs = [ciJob, ...otherJobs];
const scopeJob = { ...ciJob, name: "sync-scope", steps: [{ name: "Verified managed sync (no publication)", status: "completed", conclusion: "success" }] };
const skippedJobs = [...fullJobs.map(j => ({ ...j, conclusion: "skipped", steps: [] })), scopeJob];
const jobPages = (jobs: object[], total = jobs.length) => JSON.stringify([{ total_count: total, jobs }]);
const ciCases: [string, object, object[], Record<string, string>, boolean, boolean][] = [
  ["exact CI marker", ciRun, [ciJob], {}, true, true],
  ["irrelevant push", ciRun, [{ ...ciJob, steps: [{ ...ciJob.steps[0], conclusion: "skipped" }] }], {}, true, false],
  ["stale master", ciRun, [ciJob], { MASTER: other }, false, false],
  ["foreign head", { ...ciRun, head_repository: { id: 42 } }, [ciJob], {}, false, false],
  ["wrong workflow", { ...ciRun, workflow_id: 42 }, [ciJob], {}, false, false],
  ["wrong path", { ...ciRun, path: ".github/workflows/other.yml" }, [ciJob], {}, false, false],
  ["wrong attempt", { ...ciRun, run_attempt: 2 }, [ciJob], {}, false, false],
  ["wrong branch", { ...ciRun, head_branch: "feature" }, [ciJob], {}, false, false],
  ["PR event", { ...ciRun, event: "pull_request" }, [ciJob], {}, false, false],
  ["CI incomplete", { ...ciRun, status: "in_progress" }, [ciJob], {}, false, false],
  ["CI failure", { ...ciRun, conclusion: "failure" }, [ciJob], {}, false, false],
  ["missing marker", ciRun, [{ ...ciJob, steps: [] }], {}, false, false],
  ["duplicate marker", ciRun, [{ ...ciJob, steps: [...ciJob.steps, ...ciJob.steps] }], {}, false, false],
  ["duplicate build job", ciRun, [ciJob, ciJob], {}, false, false],
  ["wrong job source", ciRun, [{ ...ciJob, head_sha: other }], {}, false, false],
  ["wrong job attempt", ciRun, [{ ...ciJob, run_attempt: 2 }], {}, false, false],
  ["failed marker", ciRun, [{ ...ciJob, steps: [{ ...ciJob.steps[0], conclusion: "failure" }] }], {}, false, false],
];

const goodRun = { id: 123, head_sha: sha, event: "push", status: "completed", conclusion: "success", head_branch: "master" };
const lookupCases: [string, object[], boolean][] = [
  ["exact master", [goodRun], true],
  ["exact manual master", [{ ...goodRun, event: "workflow_dispatch" }], true],
  ["exact automatic latest", [{ ...goodRun, event: "workflow_run", display_title: "Latest Docker image " + sha }], true],
  ["native promotion cannot certify latest", [{ ...goodRun, event: "workflow_run", display_title: "Promote Docker image " + sha }], false],
  ["wrong SHA", [{ ...goodRun, head_sha: other }], false],
  ["PR run", [{ ...goodRun, event: "pull_request" }], false],
  ["failed", [{ ...goodRun, conclusion: "failure" }], false],
  ["unfinished", [{ ...goodRun, status: "in_progress" }], false],
  ["wrong branch", [{ ...goodRun, head_branch: "feature" }], false],
  ["missing", [], false],
  ["later failure, earlier verified build", [{ ...goodRun, id: 124, conclusion: "failure" }, goodRun], true],
];

const image = (name: string, ...tags: string[]) => ({ name, metadata: { container: { tags } } });
const shaTag = "sha-" + sha;
const latestCases: [string, unknown, string, boolean][] = [
  ["new SHA", [[image(digest, "latest")]], sha, true],
  ["already published", [[image(digest, shaTag)]], sha, false],
  ["stale master", [], other, false],
  ["API failure", null, sha, false],
  ["malformed response", { error: true }, sha, false],
];
const manifest = { source_sha: sha, workflow_run: "123", digest };
const manifestCases: [string, object, boolean][] = [
  ["exact manifest", manifest, true],
  ["wrong source", { ...manifest, source_sha: other }, false],
  ["wrong run", { ...manifest, workflow_run: "456" }, false],
  ["invalid digest", { ...manifest, digest: "latest" }, false],
  ["malformed report", { foo: "bar" }, false],
];
const promotionCases: [string, unknown, unknown, boolean][] = [
  ["new", [[image(digest, shaTag)]], [[image(digest, shaTag, "v3.5.13")]], true],
  ["same", [[image(digest, shaTag, "v3.5.13")]], [], true],
  ["conflicting", [[image(digest, shaTag), image(different, "v3.5.13")]], [], false],
  ["missing-source", [[image(different, "latest")]], [], false],
  ["changed-source", [[image(different, shaTag)]], [], false],
  ["duplicate-version", [[image(digest, shaTag, "v3.5.13"), image(different, "v3.5.13")]], [], false],
  ["duplicate-source", [[image(digest, shaTag), image(different, shaTag)]], [], false],
  ["malformed", { error: true }, [], false],
  ["api-failure", null, [], false],
  ["post_diff", [[image(digest, shaTag)]], [[image(different, "v3.5.13")]], false],
  ["post_absent", [[image(digest, shaTag)]], [[image(digest, shaTag)]], false],
];

const artifact = {
  id: 987, name: "docker-image-" + sha, expired: false, size_in_bytes: 432, digest,
  workflow_run: { id: 123, head_sha: sha, head_branch: "master", repository_id: 1167566309, head_repository_id: 1167566309 },
};
const artifactCases: [string, object[], number, boolean][] = [
  ["exact artifact", [artifact], 1, true],
  ["missing", [], 0, false],
  ["duplicate", [artifact, artifact], 2, false],
  ["truncated listing", [artifact], 2, false],
  ["expired", [{ ...artifact, expired: true }], 1, false],
  ["missing digest", [{ ...artifact, digest: null }], 1, false],
  ["invalid id", [{ ...artifact, id: 0 }], 1, false],
  ["oversize", [{ ...artifact, size_in_bytes: 65537 }], 1, false],
  ["wrong artifact name", [{ ...artifact, name: "untrusted" }], 1, false],
  ["wrong run", [{ ...artifact, workflow_run: { ...artifact.workflow_run, id: 999 } }], 1, false],
  ["wrong source", [{ ...artifact, workflow_run: { ...artifact.workflow_run, head_sha: other } }], 1, false],
  ["wrong branch", [{ ...artifact, workflow_run: { ...artifact.workflow_run, head_branch: "feature" } }], 1, false],
  ["wrong repository", [{ ...artifact, workflow_run: { ...artifact.workflow_run, head_repository_id: 42 } }], 1, false],
];

function job(name: string): string {
  const marker = "\n  " + name + ":\n";
  const start = workflow.indexOf(marker);
  if (start < 0) throw new Error("Missing job: " + name);
  return workflow.slice(start + marker.length).split(/\n {2}[a-z_]+:\n/, 1)[0];
}

it("keeps the normal PR probe read-only and every publisher dependent on non-PR preflight", () => {
  const probe = job("package_metadata");
  expect(probe).toContain("github.event_name == 'pull_request'");
  expect(probe).toContain("packages: read");
  expect(probe).not.toMatch(/checkout@|login-action@|build-push-action@|packages: write|secrets\./);
  expect(job("preflight")).toContain("(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/master') || (github.event_name == 'workflow_run'");
  expect(workflow).not.toMatch(/^  push:/m);
  expect(workflow).toContain('workflows: ["CI", "Build Electron Distributions"]');
  expect(ciWorkflow).toContain("needs: [build, verify, nginx, xlsx-provenance]");
  expect(ciWorkflow).toContain("BEFORE: ${{ github.event.before }}");
  expect(ciWorkflow).toContain("if: steps.docker_scope.outputs.publish == 'true'");
  expect(job("promote_release")).toContain("startsWith(needs.preflight.outputs.alias, 'v')");
  for (const name of ["publish_latest", "promote_release"]) {
    expect(job(name)).toContain("needs: preflight");
    expect(job(name)).toContain("packages: write");
  }
  expect(workflow).toContain("format('pr-{0}', github.event.pull_request.number)");
});

const linuxShell = process.platform === "linux" ? describe : describe.skip;
linuxShell("Docker publication trust boundary (local fixtures, no network)", () => {
  it.each(sourceCases)("source gate: %s", (_label, env, allowed) => {
    const out = execute("Require accepted source and exact master CI", preflightMock,
      { ...env, CI_RUN: JSON.stringify(ciRun), CI_JOBS: jobPages(fullJobs) }, allowed);
    if (allowed) {
      expect(out).toContain("sha=" + sha);
      expect(out).toContain(env.GITHUB_EVENT_NAME === "workflow_run" ? "alias=v3.5.13" : "alias=latest");
    }
  });

  it.each(ciCases)("completed CI trust: %s", (_label, run, jobs, extra, allowed, publish) => {
    const out = execute("Require accepted source and exact master CI", preflightMock,
      { ...ciEvent, ...extra, CI_RUN: JSON.stringify(run), CI_JOBS: jobPages([...jobs, ...otherJobs]) }, allowed);
    expect(out.includes("alias=latest")).toBe(publish);
  });

  it.each([
    ["verified sync", skippedJobs, true],
    ["missing marker", skippedJobs.slice(0, -1), false],
    ["wrong scope head", [...skippedJobs.slice(0, -1), { ...scopeJob, head_sha: other }], false],
    ["duplicate scope", [...skippedJobs, scopeJob], false],
    ["mixed conclusions", [ciJob, ...skippedJobs.slice(1)], false],
  ] as [string, object[], boolean][])("scoped master CI: %s", (_label, jobs, allowed) => {
    const out = execute("Require accepted source and exact master CI", preflightMock,
      { ...ciEvent, CI_RUN: JSON.stringify(ciRun), CI_JOBS: jobPages(jobs) }, allowed);
    expect(out).not.toContain("alias=");
  });

  it.each([
    ["full", fullJobs, true],
    ["scoped skip", skippedJobs, false],
    ["missing", fullJobs.slice(0, -1), false],
    ["duplicate", [...fullJobs, ciJob], false],
    ["wrong SHA", [{ ...ciJob, head_sha: other }, ...otherJobs], false],
    ["wrong attempt", [{ ...ciJob, run_attempt: 2 }, ...otherJobs], false],
    ["failed", [{ ...ciJob, conclusion: "failure" }, ...otherJobs], false],
    ["skipped", [{ ...ciJob, conclusion: "skipped" }, ...otherJobs], false],
  ] as [string, object[], boolean][])("manual Docker and desktop publication require actual full CI: %s", (_label, jobs, allowed) => {
    const env = { CI_RUN: JSON.stringify(ciRun), CI_JOBS: jobPages(jobs) };
    const out = execute("Require accepted source and exact master CI", preflightMock, env, allowed);
    expect(out.includes("alias=latest")).toBe(allowed);
    execute("CI passed on this commit", preflightMock, env, allowed);
  });

  it("rejects a truncated full-job listing for both publication gates", () => {
    const env = { CI_RUN: JSON.stringify(ciRun), CI_JOBS: jobPages(fullJobs, fullJobs.length + 1) };
    execute("Require accepted source and exact master CI", preflightMock, env, false);
    execute("CI passed on this commit", preflightMock, env, false);
  });

  it.each([
    ["docs only", "AGENTS.md\nCLAUDE.md\n.claude/skills/a.md\n.github/workflows/docker.yml", true, false],
    ["app and docs", "AGENTS.md\nsrc/index.ts", true, true],
    ["earlier commit source change in range", "src/index.ts", true, true],
    ["workflow test changed", "test/dockerPublication.test.ts", true, true],
    ["empty diff", "", true, false],
    ["unknown predecessor", "src/index.ts", false, false],
    ["unfetchable predecessor", "src/index.ts", true, false],
    ["diff failure after partial output", "src/index.ts", true, false],
  ])("exact push paths: %s", (_label, paths, beforeValid, publish) => {
    const mock = String.raw`git() {
  case "$1" in
    rev-parse) echo "$AFTER" ;;
    cat-file) [[ "$PATH_CASE" != "unfetchable predecessor" ]] ;;
    fetch) return 1 ;;
    diff) [[ "$*" == "diff --name-only --no-renames -z $BEFORE $AFTER --" ]] || return 1
      if [[ -n "$PATHS" ]]; then while IFS= read -r path; do printf '%s\0' "$path"; done <<< "$PATHS"; fi
      [[ "$PATH_CASE" != "diff failure after partial output" ]] ;;
    *) return 1 ;;
  esac
}`;
    const out = execute("Classify exact master push for Docker", mock, { PATHS: String(paths), PATH_CASE: String(_label), BEFORE: beforeValid ? other : "0".repeat(40) }, true);
    expect(out.includes("publish=true")).toBe(publish);
  });

  it.each(lookupCases)("image run: %s", (_label, runs, allowed) => {
    const out = execute("Locate exact-source successful image build",
      'gh() { if [[ "$2" == --paginate ]]; then printf "%s\\n" "$IMAGE_JOB"; else printf "%s\\n" "$RUNS"; fi; }\nsleep() { if [[ -n "$NEXT_RUNS" ]]; then RUNS=$NEXT_RUNS; fi; }\n',
      { RUNS: JSON.stringify({ workflow_runs: runs }), IMAGE_JOB: JSON.stringify([{ jobs: [{ name: "publish_latest", run_id: 123, head_sha: sha, status: "completed", conclusion: "success" }] }]) }, allowed);
    if (allowed) expect(out).toContain("run_id=123");
  });

  it("skips a successful no-publication run and finds the exact existing image", () => {
    const runs = [{ ...goodRun, id: 124, event: "workflow_run", display_title: "Latest Docker image " + sha }, goodRun];
    const jobFor = (id: number, conclusion: string) => JSON.stringify([{ jobs: [{ name: "publish_latest", run_id: id, head_sha: sha, status: "completed", conclusion }] }]);
    const out = execute("Locate exact-source successful image build",
      'gh() { if [[ "$*" == */runs/124/jobs* ]]; then printf "%s\\n" "$SKIP_JOB"; elif [[ "$*" == */runs/123/jobs* ]]; then printf "%s\\n" "$IMAGE_JOB"; else printf "%s\\n" "$RUNS"; fi; }',
      { RUNS: JSON.stringify({ workflow_runs: runs }), SKIP_JOB: jobFor(124, "skipped"), IMAGE_JOB: jobFor(123, "success") }, true);
    expect(out).toContain("run_id=123");
  });

  it("waits for the exact queued image run to complete", () => {
    const out = execute("Locate exact-source successful image build",
      'gh() { if [[ "$2" == --paginate ]]; then printf "%s\\n" "$IMAGE_JOB"; else printf "%s\\n" "$RUNS"; fi; }\nsleep() { RUNS=$NEXT_RUNS; }\n',
      { RUNS: JSON.stringify({ workflow_runs: [{ ...goodRun, status: "queued", conclusion: null }] }),
        NEXT_RUNS: JSON.stringify({ workflow_runs: [goodRun] }), IMAGE_JOB: JSON.stringify([{ jobs: [{ name: "publish_latest", run_id: 123, head_sha: sha, status: "completed", conclusion: "success" }] }]) }, true);
    expect(out).toContain("run_id=123");
  });

  it.each(artifactCases)("artifact transport identity: %s", (_label, artifacts, total, allowed) => {
    const out = execute("Bind exact image proof artifact", 'gh() { printf "%s\\n" "$ARTIFACTS"; }\n',
      { ARTIFACTS: JSON.stringify({ total_count: total, artifacts }) }, allowed);
    if (allowed) {
      expect(out).toContain("artifact_id=987");
      expect(out).toContain("digest=" + digest);
    }
  });

  it.each(["regular", "extra", "symlink", "nested", "oversize"])("proof containment: %s", (kind) => {
    const dir = mkdtempSync(join(tmpdir(), "frogconvert-proof-"));
    try {
      const proof = join(dir, "image-proof");
      mkdirSync(proof);
      if (kind === "symlink") {
        writeFileSync(join(dir, "outside.json"), "{}");
        symlinkSync(join(dir, "outside.json"), join(proof, "image.json"));
      } else {
        writeFileSync(join(proof, "image.json"), kind === "oversize" ? "x".repeat(4097) : "{}");
      }
      if (kind === "extra") writeFileSync(join(proof, "extra.json"), "{}");
      if (kind === "nested") mkdirSync(join(proof, "extra"));
      execute("Require only the regular proof file", "", {}, kind === "regular", dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(latestCases)("immutable SHA: %s", (_label, versions, master, allowed) => {
    execute("Require current master and unused SHA alias", String.raw`gh() {
  if [[ "$2" == */heads/master ]]; then echo "$MASTER"; elif [[ "$VERSIONS" != null ]]; then printf '%s\n' "$VERSIONS"; else return 1; fi
}
`, { VERSIONS: JSON.stringify(versions), MASTER: master }, allowed);
  });

  it.each(manifestCases)("digest provenance: %s", (_label, fixture, allowed) => {
    const out = execute("Validate exact-run image digest record", `jq() {
  local args=("$@")
  local last=$(( $# - 1 ))
  [[ "\${args[$last]}" == image-proof/image.json ]] || return 99
  unset 'args[last]'
  printf '%s\\n' "$MANIFEST" | command jq "\${args[@]}"
}
`, { MANIFEST: JSON.stringify(fixture) }, allowed);
    if (allowed) expect(out).toContain("digest=" + digest);
  });

  it.each(promotionCases)("immutable version alias: %s", (label, versions, post, allowed) => {
    execute("Promote the recorded digest without rebuilding or overwriting", String.raw`gh() {
  [[ "$VERSIONS" != null ]] || return 1
  if [[ "$PROMOTED" == yes ]]; then printf '%s\n' "$POST"; else printf '%s\n' "$VERSIONS"; fi
}
docker() {
  [[ "$CASE" == new || "$CASE" == post_diff || "$CASE" == post_absent ]] || return 99
  [[ "$*" == "buildx imagetools create --prefer-index=false --tag $IMAGE:$ALIAS $IMAGE@$SOURCE_DIGEST" ]] || return 98
  PROMOTED=yes
}
sleep() { :; }
`, { CASE: label, VERSIONS: JSON.stringify(versions), POST: JSON.stringify(post) }, allowed);
  });
});
