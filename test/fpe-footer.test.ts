import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { prerender } from "../src/components/prerender.tsx";

const read = (relative: string) => readFileSync(new URL("../" + relative, import.meta.url), "utf8");

describe("shared footer FPE attribution", () => {
  const source = prerender("app");
  const css = read("src/styles/global.css");

  it("has the approved copy and only one decorative canonical mark", () => {
    expect(source).toContain('designed by <span class="footer-signature">François');
    expect(source).not.toContain("designed with ♥ by François");
    expect(source.match(/data-fpe-mark/g)).toHaveLength(1);
    expect(source).toContain('viewBox="0 0 293 250"');
    expect(source).toContain('d="M0 0H293V148H168V205H293V250H124V148H46V102H124V45H0Z M168 45H249V102H168Z"');
    expect(source).toContain('fill="currentColor"');
    expect(source).toContain('aria-hidden="true"');
  });

  it("exposes the requested documentation routes and the existing frogQuiz link", () => {
    const footer = source.match(/<footer id="page-footer"[\s\S]*?<\/footer>/)?.[0];
    expect(footer).toBeDefined();
    expect(footer).toContain('aria-label="Footer navigation"');
    const links = [...footer!.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(([, href, text]) => [text, href]);
    expect(links).toEqual([
      ["Docs", "/docs/index.html"],
      ["Terms", "/docs/index.html#TERMS.md"],
      ["Privacy", "/docs/index.html#SECURITY.md"],
      ["Attribution", "/docs/index.html#ATTRIBUTION.md"],
      ["frogQuiz", "https://frogquiz.xyz/"],
    ]);
    expect(footer).not.toContain("not an official product");
    for (const [file, label] of [["docs/TERMS.md", "Terms"], ["SECURITY.md", "Security"], ["docs/ATTRIBUTION.md", "Attribution"]]) {
      expect(read(file)).toMatch(new RegExp(`^<!-- docs-frontmatter[\\s\\S]*?label: ${label}\\r?\\n`));
    }
  });

  it("allows links to wrap and visibly indicates keyboard focus", () => {
    expect(css).toMatch(/\.footer-text\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.footer-links\s*\{[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.footer-text a:focus-visible\s*\{[^}]*outline:\s*2px solid currentColor/);
  });

  it("keeps the icon adjacent to the name, 0.65em tall, baseline-aligned", () => {
    expect(css).toMatch(/\.footer-signature\s*\{[^}]*align-items:\s*baseline/);
    expect(css).toMatch(/\.footer-signature\s*\{[^}]*gap:\s*0\.25em/);
    expect(css).toMatch(/\.footer-fpe-mark\s*\{[^}]*height:\s*0\.65em/);
    expect(css).toMatch(/\.footer-fpe-mark\s*\{[^}]*color:\s*inherit/);
  });
});
