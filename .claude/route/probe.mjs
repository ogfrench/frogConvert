import fs from "node:fs";
import path from "node:path";

const LOCKS = [".pr/WRITER", ".pr/LOCK"];

export function probe(dir) {
  const has = (p) => fs.existsSync(path.join(dir, p));
  let hasVerifier = has("test");
  if (has("package.json")) {
    try {
      const scripts = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).scripts ?? {};
      hasVerifier = hasVerifier || Boolean(scripts.test);
    } catch {
      hasVerifier = hasVerifier;
    }
  }
  const lockHeld = LOCKS.some(has);
  const parts = ["src", "producer", "consumer"].filter(has).length;
  return { hasVerifier, touchesSharedState: lockHeld || undefined, filesTouched: Math.max(1, parts) };
}
