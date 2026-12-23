/** Where an in-repo link of a document shown in the docs app has to lead. */
const REPO = "https://github.com/ogfrench/frogConvert/blob/master/";

export type DocLink = { doc: string; anchor: string } | { url: string };

/** Null for links that already work: anchors, full URLs and site paths. */
export function docLink(href: string, from: string, known: readonly string[], rootDocs: readonly string[]): DocLink | null {
  if (/^(#|\/|[a-z][a-z0-9+.-]*:)/i.test(href)) return null;
  const base = REPO + (rootDocs.includes(from) ? "" : "docs/");
  const url = new URL(href, base);
  const path = url.href.slice(REPO.length).split("#")[0];
  const doc = known.find(k => path === k || path === `docs/${k}`);
  return doc ? { doc, anchor: url.hash.slice(1) } : { url: url.href };
}
