import { appendFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

export function logPath(env = process.env, home = homedir()) {
  const set = env.ROUTE_LOG;
  if (set === "off") return null;
  return set || join(home, ".claude", "route-log.jsonl");
}

export function entryFor(plan, prompt, cwd, now = new Date()) {
  return {
    at: now.toISOString(),
    project: createHash("sha256").update(cwd).digest("hex").slice(0, 8),
    tier: plan.tier,
    model: plan.model,
    context: plan.context,
    verify: plan.verify,
    skill: plan.skill ?? null,
    escalateTo: plan.escalateTo ?? null,
    chars: prompt.length,
  };
}

export function appendRoute(entry, env = process.env, home = homedir()) {
  const file = logPath(env, home);
  if (!file) return false;
  try {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify(entry)}\n`);
    return true;
  } catch {
    return false;
  }
}

export function readLog(file) {
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

const tally = (entries, key) => {
  const out = {};
  for (const e of entries) {
    const k = e[key] ?? "none";
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};

export function summarize(entries, sinceMs = 0) {
  const recent = entries.filter((e) => Date.parse(e.at) >= sinceMs);
  const lengths = recent.map((e) => e.chars).sort((a, b) => a - b);
  return {
    prompts: recent.length,
    projects: new Set(recent.map((e) => e.project)).size,
    tier: tally(recent, "tier"),
    model: tally(recent, "model"),
    context: tally(recent, "context"),
    skill: tally(recent, "skill"),
    escalateTo: tally(recent, "escalateTo"),
    medianChars: lengths.length ? lengths[Math.floor(lengths.length / 2)] : 0,
  };
}

const AUTOMATED = /^\s*(?:<system-reminder>\s*)?(?:\[SYSTEM NOTIFICATION\b|The text below is the output of a hook\b|<task-notification>)/;

export function isAutomated(prompt) {
  return AUTOMATED.test(prompt.slice(0, 400));
}
