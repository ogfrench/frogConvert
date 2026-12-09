import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { addedCommentViolations, newDependencies, hasAdr } from "./comments.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 << 20, stdio: ["ignore", "pipe", "ignore"] });

let diff = "";
let paths = [];
try {
  diff = git("diff", "--no-ext-diff", "--unified=0", "HEAD", "--");
  paths = git("status", "--porcelain", "--untracked-files=all").split("\n").filter(Boolean).map((l) => l.slice(3));
} catch {
  process.exit(0);
}

const messages = [];
const findings = addedCommentViolations(diff);
if (findings.length) {
  messages.push(`Added source comments: ${findings.join(", ")}. Remove them: express intent in code and tests; a workaround may keep one line citing its issue, for example "workaround: #123".`);
}

const added = [];
for (const file of paths.filter((p) => /(?:^|\/)package\.json$/.test(p))) {
  try {
    const before = JSON.parse(git("show", `HEAD:${file}`));
    const after = JSON.parse(fs.readFileSync(file, "utf8"));
    added.push(...newDependencies(before, after).map((n) => `${file}: ${n}`));
  } catch {
    continue;
  }
}
if (added.length && !hasAdr(paths)) {
  messages.push(`New dependencies without an ADR in this change: ${added.join(", ")}. Write the decision down in docs/adr/.`);
}
if (messages.length) console.error(messages.join("\n"));
