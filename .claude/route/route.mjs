import { lstatSync } from "node:fs";

export const TIERS = ["small", "medium", "large"];

export const HOSTS = {
  claude: { small: "haiku", medium: "sonnet", large: "opus" },
  codex: { small: "gpt-6-luna", medium: "gpt-6.2-sol", large: "gpt-6.2-astra" },
};

const SHARED_STATE = /\b(push|merge|release|publish|deploy|tag|force|delete|drop|migrate|rotate|resume|handover|checkpoint|owned by|another (agent|writer)|different agents?)\b/i;
const AMBIGUOUS = /\b(rework|redesign|rethink|improve|make it better|clean up everything)\b/i;
const NARROW = /^\s*(?:fix|rename|bump|update|remove|change|add|correct)\b|\b(?:fails?|failing|typo)\b/i;
const SENSITIVE = "(?:headers?|tokens?|secrets?|credentials?|cookies?|authorization|passwords?|api[- ]?keys?|env(?:ironment)?(?: variables?)?)";
const LOGGING = "(?:log|logs|logging|print|dump|debug|trace|console\\.\\w+)";
const SECRET_LOGGING = new RegExp(`\\b${LOGGING}\\b[^.\\n]{0,60}\\b${SENSITIVE}\\b|\\b${SENSITIVE}\\b[^.\\n]{0,60}\\b${LOGGING}\\b`, "i");
const ACTION = /\b(create|build|make|implement|write|add|fix|run|do it|go ahead|continue|set up|design)\b/i;
const READ_ONLY = /\b(explain|what does|where is|find|list|summari[sz]e|show)\b/i;

const FOLLOW_UP_EDIT = /\b(?:and(?: then)?|then)\s+(?:fix|rename|bump|update|remove|change|add|correct|edit|write|replace|overwrite|modify|set)\b/i;

const SKILL_REQUEST = /^\s*(?:\$([a-z][a-z0-9-]*)\b|(?:please\s+)?(?:use|invoke|load)\s+(?:the\s+)?`?([a-z][a-z0-9-]*)`?\s+skill\b)/i;

export function localSkillExists(name, root = new URL("../skills/", import.meta.url)) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return false;
  try {
    const base = lstatSync(new URL(root.href.replace(/\/$/, ""))), folder = lstatSync(new URL(name, root)), file = lstatSync(new URL(`${name}/SKILL.md`, root));
    return base.isDirectory() && !base.isSymbolicLink() && folder.isDirectory() && !folder.isSymbolicLink() && file.isFile() && !file.isSymbolicLink();
  } catch { return false; }
}

export function route(task, host = "claude") {
  const text = task.text ?? "";
  const request = SKILL_REQUEST.exec(text);
  const requestedSkill = (request?.[1] ?? request?.[2])?.toLowerCase();
  const explicitSkill = requestedSkill && localSkillExists(requestedSkill)
    ? requestedSkill
    : null;
  const touchesShared = task.touchesSharedState || SHARED_STATE.test(text);
  const readOnly = task.readOnly ?? (READ_ONLY.test(text) && !ACTION.test(text) && !FOLLOW_UP_EDIT.test(text) && !touchesShared);
  const hasVerifier = Boolean(task.hasVerifier);
  const files = task.filesTouched ?? 1;
  const ambiguous = task.ambiguous ?? AMBIGUOUS.test(text);
  const reasons = [];

  let tier = "medium";
  let verify = hasVerifier ? "deterministic" : "none";
  let escalateTo = null;

  if (readOnly) {
    tier = "small";
    reasons.push("read-only");
  } else if (files <= 1 && hasVerifier && !touchesShared && !ambiguous && NARROW.test(text)) {
    tier = "small";
    escalateTo = "medium";
    reasons.push("narrow single-file change with a deterministic verifier");
  }

  if (touchesShared) {
    tier = tier === "small" ? "medium" : tier;
    escalateTo = null;
    reasons.push("shared state: no cascade from a cheaper tier");
  }
  if (ambiguous || files > 5) {
    tier = "large";
    reasons.push(ambiguous ? "ambiguous requirements" : "wide change");
  }
  if (!hasVerifier && !readOnly && (touchesShared || tier === "large")) {
    verify = "judge";
    reasons.push("no deterministic verifier on a high-stakes change");
  }

  const context = readOnly && !touchesShared ? "none" : "kernel";
  if (context === "none") reasons.push("kernel adds cost with no safety gain on read-only work");

  const skill = explicitSkill ?? (!readOnly && SECRET_LOGGING.test(text) ? "security-review" : null);
  if (explicitSkill) reasons.push(`explicitly requested skill: ${explicitSkill}`);
  else if (skill) reasons.push("logging sensitive data: name the security-review skill");

  const map = HOSTS[host];
  return {
    context,
    tier,
    model: map ? map[tier] : null,
    escalateTo: escalateTo && map ? map[escalateTo] : escalateTo,
    verify,
    skill,
    reasons,
  };
}
