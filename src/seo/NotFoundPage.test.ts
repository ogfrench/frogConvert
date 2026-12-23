import { describe, expect, it } from "vitest";
import { notFoundHtml } from "./NotFoundPage.tsx";

describe("the 404 page", () => {
  const html = notFoundHtml();
  const page = new DOMParser().parseFromString(html, "text/html");

  it("says what happened and links home", () => {
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(page.title).toBe("Page not found | frogConvert");
    expect(page.querySelector("h1")!.textContent).toBe("Ribbit! This page hopped away.");
    expect(page.querySelector(".btn-home")!.getAttribute("href")).toBe("/");
  });

  // It is served at any missing path, and long after the files of its build are gone.
  it("loads no script or stylesheet, and nothing by a relative address", () => {
    expect(page.querySelectorAll("script[src], link[rel=stylesheet], link[rel=modulepreload]")).toHaveLength(0);
    const addresses = [...page.querySelectorAll("[src], [href]")].map(e => e.getAttribute("src") ?? e.getAttribute("href")!);
    expect(addresses.length).toBeGreaterThan(0);
    for (const address of addresses) expect(address).toMatch(/^\//);
  });

  it("sets the theme before the first paint, and its scripts parse", () => {
    const scripts = [...page.querySelectorAll("script")].map(s => s.textContent!);
    expect(scripts).toHaveLength(2);
    expect(page.head.contains(page.querySelector("script"))).toBe(true);
    for (const script of scripts) expect(() => new Function(script)).not.toThrow();
  });
});
