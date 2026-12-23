import { describe, expect, it } from "vitest";
import { docLink } from "./links.ts";

const known = ["README.md", "ARCHITECTURE.md", "CONTRIBUTING.md"];
const root = ["README.md"];

describe("docLink", () => {
  it("opens a known document in place, from the root or from docs/", () => {
    expect(docLink("docs/ARCHITECTURE.md", "README.md", known, root)).toEqual({ doc: "ARCHITECTURE.md", anchor: "" });
    expect(docLink("ARCHITECTURE.md#code", "CONTRIBUTING.md", known, root)).toEqual({ doc: "ARCHITECTURE.md", anchor: "code" });
    expect(docLink("../README.md", "CONTRIBUTING.md", known, root)).toEqual({ doc: "README.md", anchor: "" });
  });
  it("sends anything else to the repository", () => {
    expect(docLink("../AGENTS.md", "CONTRIBUTING.md", known, root))
      .toEqual({ url: "https://github.com/ogfrench/frogConvert/blob/master/AGENTS.md" });
  });
  it("leaves working links alone", () => {
    for (const href of ["#top", "https://example.com", "/convert/", "mailto:a@b.c"]) {
      expect(docLink(href, "README.md", known, root)).toBeNull();
    }
  });
});
