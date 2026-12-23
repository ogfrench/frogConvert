import { route } from "./route.mjs";
import { probe } from "./probe.mjs";
import { appendRoute, entryFor, isAutomated } from "./log.mjs";

let input = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) input += chunk;
let event = {};
try {
  event = JSON.parse(input);
} catch {
  process.exit(0);
}
const prompt = event.prompt ?? "";
if (prompt.length < 12 || prompt.trimStart().startsWith("/") || isAutomated(prompt)) process.exit(0);

const plan = route({ text: prompt, ...probe(event.cwd ?? process.cwd()) });
if (plan.skill) {
  const hint = `route: skill=${plan.skill}; use the named skill when applicable.`;
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: hint } }));
}

appendRoute(entryFor(plan, prompt, event.cwd ?? process.cwd()));
