import { appendFileSync } from "node:fs";
import { route } from "./route.mjs";
import { probe } from "./probe.mjs";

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
if (prompt.length < 12 || prompt.trimStart().startsWith("/")) process.exit(0);

const plan = route({ text: prompt, ...probe(event.cwd ?? process.cwd()) });
const line = `route: tier=${plan.tier} model=${plan.model} context=${plan.context} verify=${plan.verify}${plan.skill ? ` skill=${plan.skill}` : ""}${plan.escalateTo ? ` escalate=${plan.escalateTo}` : ""} (${plan.reasons.join("; ")})`;
console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: line } }));

if (process.env.ROUTE_LOG) {
  appendFileSync(process.env.ROUTE_LOG, `${JSON.stringify({ at: new Date().toISOString(), tier: plan.tier, model: plan.model, context: plan.context, chars: prompt.length })}\n`);
}
