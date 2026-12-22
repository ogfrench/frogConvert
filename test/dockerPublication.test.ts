import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(new URL("../.github/workflows/docker.yml", import.meta.url), "utf8");
const sha = "a".repeat(40);
const other = "b".repeat(40);
const digest = "sha256:" + "1".repeat(64);
const different = "sha256:" + "2".repeat(64);

function script(name: string): string {
  const lines = workflow.split("\n");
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
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/heads/master",
  SOURCE_SHA: sha,
  MASTER: sha,
  OTHER: other,
  TAGOBJ: "c".repeat(40),
  RUN_REPO: "ogfrench/frogConvert",
  RUN_CONCLUSION: "success",
  RUN_EVENT: "workflow_dispatch",
  GITHUB_OUTPUT: "/dev/stdout",
  CASE: "valid",
  PROMOTED: "no",
  ALIAS: "v3.5.13",
  SOURCE_DIGEST: digest,
  IMAGE: "ghcr.io/ogfrench/frogconvert",
  IMAGE_RUN_ID: "123",
};

function execute(name: string, mock: string, env: Record<string, string>, allowed: boolean) {
  const r = spawnSync("bash", ["--noprofile", "--norc", "-ec", "exec 3> >(cat); export GITHUB_OUTPUT=/dev/fd/3\n" + mock + "\n" + script(name)], {
    env: { ...base, ...env },
    encoding: "utf8",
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
  case "$2" in
    */git/ref/heads/master) [[ "$CASE" == api_error ]] && return 1; echo "$MASTER" ;;
    */compare/*) [[ "$CASE" == diverged ]] && { echo "$OTHER"; return; }; echo "$SOURCE_SHA" ;;
    */contents/package.json*) if [[ "$CASE" == bad_version ]]; then printf '%s' '{"version":"latest"}' | base64; else printf '%s' '{"version":"3.5.13"}' | base64; fi ;;
    */git/ref/tags/*) if [[ "$CASE" == moved ]]; then echo "commit $OTHER"; elif [[ "$CASE" == annotated ]]; then echo "tag $TAGOBJ"; else echo "commit $SOURCE_SHA"; fi ;;
    */git/tags/*) echo "commit $SOURCE_SHA" ;;
    */actions/workflows/ci.yml/runs*) case "$CASE" in ci_fail) echo "$SOURCE_SHA master push completed failure";; ci_missing) echo none;; wrong_ci) echo "$OTHER master push completed success";; pr_ci) echo "$SOURCE_SHA master pull_request completed success";; ci_unfinished) echo "$SOURCE_SHA master push in_progress pending";; *) echo "$SOURCE_SHA master push completed success";; esac ;;
    *) return 1 ;;
  esac
}
sleep() { :; }
`;

const release = { GITHUB_EVENT_NAME: "workflow_run", MASTER: other };
const sourceCases: Case[] = [
  ["master green", {}, true],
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

const goodRun = { id: 123, head_sha: sha, event: "push", status: "completed", conclusion: "success", head_branch: "master" };
const lookupCases: [string, object[], boolean][] = [
  ["exact master", [goodRun], true],
  ["exact manual master", [{ ...goodRun, event: "workflow_dispatch" }], true],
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

const linuxShell = process.platform === "win32" ? describe.skip : describe;
linuxShell("Docker publication trust boundary (local fixtures, no network)", () => {
  it.each(sourceCases)("source gate: %s", (_label, env, allowed) => {
    const out = execute("Require accepted source and exact master CI", preflightMock, env, allowed);
    if (allowed) {
      expect(out).toContain("sha=" + sha);
      expect(out).toContain(env.GITHUB_EVENT_NAME === "workflow_run" ? "alias=v3.5.13" : "alias=latest");
    }
  });

  it.each(lookupCases)("image run: %s", (_label, runs, allowed) => {
    const out = execute("Locate exact-source successful image build",
      'gh() { printf "%s\\n" "$RUNS"; }\n',
      { RUNS: JSON.stringify({ workflow_runs: runs }) }, allowed);
    if (allowed) expect(out).toContain("run_id=123");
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
