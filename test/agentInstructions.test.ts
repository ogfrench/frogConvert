import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const at = (relative: string) => resolve(process.cwd(), relative);
const read = (relative: string) => readFileSync(at(relative), "utf8");

describe("agent instruction files", () => {
  it("keeps CLAUDE.md as a bare import of AGENTS.md", () => {
    expect(read("CLAUDE.md").trim()).toBe("@AGENTS.md");
  });

  it("holds AGENTS.md within its line and size caps", () => {
    const agents = read("AGENTS.md");
    expect(agents.split("\n").length).toBeLessThanOrEqual(200);
    expect(agents.length).toBeLessThanOrEqual(12500);
  });
});

describe("shared plugin skills", () => {
  const skillsDir = "integrations/ai-plugins/shared/skills/";
  const names = readdirSync(at(skillsDir));

  it("ships the four expected skills", () => {
    expect([...names].sort()).toEqual(["compress-files", "convert-files", "edit-pdfs", "inspect-formats"]);
  });

  it.each(names)("%s has a matching name and a short trigger description", (name) => {
    const front = read(`${skillsDir}${name}/SKILL.md`).match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
    expect(front).toMatch(new RegExp(`^name: ${name}$`, "m"));
    const description = front.match(/^description: (.+)$/m)?.[1] ?? "";
    expect(description.length).toBeGreaterThan(20);
    expect(description.length).toBeLessThanOrEqual(400);
  });
});
