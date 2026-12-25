// @vitest-environment node
import { it } from "vitest";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, renameSync, unlinkSync, symlinkSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const test = process.platform === "linux" ? it : it.skip;
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const workflow = readFileSync(resolve(process.cwd(), ".github/workflows/ci.yml"), "utf8");
const script = workflow.split("          script: |\n")[1].split("      - name: Verified managed sync (no publication)")[0]
  .split("\n").map(line => line.slice(12)).join("\n");
const scope = new AsyncFunction("require", "context", "github", "core", "process", script);
const repo = { id: 1167566309, full_name: "ogfrench/frogConvert" };
const user = { id: 348242644, login: "fpe-agentic-workflow-sync[bot]" };
const revision = "e".repeat(40), oldRevision = "d".repeat(40);
const cases = ["canonical-push", "canonical-pr", "wrong-actor", "wrong-pr-repo", "wrong-base", "wrong-merge", "open-pr", "duplicate-pr", "missing-pr", "wrong-branch", "wrong-head", "wrong-parent", "forced", "rerun", "mixed-app", "workflow-change", "lock-change", "addition", "deletion", "rename", "mode-change", "symlink", "manifest-only", "manifest-drift", "wrong-blob", "stale-upstream", "unmanaged", "prior-skipped", "prior-failed", "prior-duplicate-job", "prior-missing", "prior-sha", "prior-attempt", "prior-run-id", "prior-pending", "newer-failure", "truncated-runs", "truncated-jobs", "wrong-prior-event", "wrong-prior-repo", "api-error", "pr-wrong-parent"];
for (const kind of cases) test("managed sync scope: " + kind, async () => {
  const dir = mkdtempSync(join(tmpdir(), "frogconvert-scope-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q", "-b", "master"); git("config", "user.name", "CI fixture"); git("config", "user.email", "ci@example.invalid"); git("config", "core.filemode", "true");
    const root = ".claude/skills/visual-loop", skill = join(dir, root, "SKILL.md");
    const manifest = join(dir, ".claude/claude-code-setup.json");
    mkdirSync(join(dir, root), { recursive: true });
    writeFileSync(skill, "original\n");
    const stable = { source: "https://github.com/ogfrench/fpe-agentic-workflow", copied: [root] };
    writeFileSync(manifest, JSON.stringify({ ...stable, source_revision: oldRevision, snapshot_sha256: "1".repeat(64) }));
    git("add", "."); git("commit", "-qm", "base"); const before = git("rev-parse", "HEAD").trim();
    const isPr = kind === "canonical-pr" || kind === "pr-wrong-parent";
    if (isPr) git("checkout", "-qb", "chore/fpe-agentic-workflow-sync");
    writeFileSync(manifest, JSON.stringify({ ...stable, copied: kind === "manifest-drift" ? [] : stable.copied, source_revision: revision, snapshot_sha256: "2".repeat(64) }));
    if (kind !== "manifest-only") writeFileSync(skill, "updated\n");
    const blob = git("hash-object", skill).trim();
    if (kind === "mixed-app") writeFileSync(join(dir, "app.ts"), "export {}\n");
    if (kind === "workflow-change") { mkdirSync(join(dir, ".github/workflows"), { recursive: true }); writeFileSync(join(dir, ".github/workflows/ci.yml"), "jobs: {}\n"); }
    if (kind === "lock-change") writeFileSync(join(dir, "bun.lock"), "new lock\n");
    if (kind === "addition") writeFileSync(join(dir, root, "extra.md"), "new\n");
    if (kind === "deletion") unlinkSync(skill);
    if (kind === "rename") renameSync(skill, join(dir, root, "renamed.md"));
    if (kind === "mode-change") chmodSync(skill, 0o755);
    if (kind === "symlink") { unlinkSync(skill); symlinkSync(manifest, skill); }
    if (kind === "unmanaged") { mkdirSync(join(dir, ".claude/skills/unmanaged")); writeFileSync(join(dir, ".claude/skills/unmanaged/SKILL.md"), "new\n"); }
    git("add", "."); git("commit", "-qm", "sync"); const prHead = git("rev-parse", "HEAD").trim();
    if (isPr && kind !== "pr-wrong-parent") { git("checkout", "-q", "master"); git("merge", "--no-ff", "-qm", "merge", "chore/fpe-agentic-workflow-sync"); }
    const head = git("rev-parse", "HEAD").trim();
    const pr = { user: kind === "wrong-actor" ? { id: 2, login: "other" } : user, state: kind === "open-pr" ? "open" : "closed", merged_at: "2026-12-25T10:00:00Z", merge_commit_sha: kind === "wrong-merge" ? "f".repeat(40) : head,
      base: { ref: "master", sha: kind === "wrong-base" ? "f".repeat(40) : before, repo }, head: { ref: "chore/fpe-agentic-workflow-sync", sha: prHead, repo: kind === "wrong-pr-repo" ? { id: 42 } : repo } };
    const event = { before: kind === "wrong-parent" ? "f".repeat(40) : before, after: head, ref: "refs/heads/master", repository: repo, forced: kind === "forced", created: false, deleted: false };
    const context = { eventName: isPr ? "pull_request" : "push", ref: kind === "wrong-branch" ? "refs/heads/other" : event.ref, sha: kind === "wrong-head" ? "f".repeat(40) : head, repo: { owner: "ogfrench", repo: "frogConvert" }, payload: isPr ? { pull_request: pr } : event };
    const run = { id: 123, path: ".github/workflows/ci.yml", name: "CI", head_sha: before, head_branch: "master", event: kind === "wrong-prior-event" ? "pull_request" : "push", status: kind === "prior-pending" ? "in_progress" : "completed", conclusion: kind === "prior-failed" ? "failure" : "success", run_attempt: 1, repository: repo, head_repository: kind === "wrong-prior-repo" ? { id: 42 } : repo };
    const jobs = ["build", "verify", "nginx", "xlsx-provenance"].map(name => ({ name, head_sha: before, run_id: 123, run_attempt: 1, status: "completed", conclusion: "success" }));
    if (kind === "prior-skipped") jobs[0].conclusion = "skipped";
    if (kind === "prior-duplicate-job") jobs.push({ ...jobs[0] });
    if (kind === "prior-missing") jobs.pop();
    if (kind === "prior-sha") jobs[0].head_sha = head;
    if (kind === "prior-attempt") jobs[0].run_attempt = 2;
    if (kind === "prior-run-id") jobs[0].run_id = 124;
    const runs = kind === "newer-failure" ? [run, { ...run, id: 124, conclusion: "failure" }] : [run];
    const github = {
      rest: {
        git: { getRef: async () => { if (kind === "api-error") throw Error("offline"); return { data: { object: { sha: kind === "stale-upstream" ? oldRevision : revision } } }; } },
        repos: { getContent: async () => ({ data: { type: "file", sha: kind === "wrong-blob" ? "f".repeat(40) : blob } }), listPullRequestsAssociatedWithCommit: async () => ({ data: kind === "missing-pr" ? [] : kind === "duplicate-pr" ? [pr, pr] : [pr] }) },
        actions: { listWorkflowRuns: async params => { assert.equal(params.head_sha, before); assert.equal(params.event, "push"); return { data: { total_count: kind === "truncated-runs" ? 21 : runs.length, workflow_runs: runs } }; } },
      },
      request: async (route, params) => { assert.equal(params.run_id, 123); assert.equal(params.attempt_number, 1); return { data: { total_count: kind === "truncated-jobs" ? 101 : jobs.length, jobs } }; },
    };
    let fast;
    const core = { info() {}, setOutput(name, value) { assert.equal(name, "fast"); fast = value; } };
    await scope(name => { assert.equal(name, "node:child_process"); return { execFileSync: (program, args, opts) => execFileSync(program, args, { ...opts, cwd: dir }) }; }, context, github, core, { env: { GITHUB_RUN_ATTEMPT: kind === "rerun" ? "2" : "1" } });
    assert.equal(fast, String(kind === "canonical-push" || kind === "canonical-pr"));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
