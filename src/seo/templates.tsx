// ---------------------------------------------------------------------------
// HTML for the generated static pages
// ---------------------------------------------------------------------------
// These pages exist to be readable without JavaScript. That is the whole
// point: LLM retrieval fetchers largely do not execute JS, and a crawler that
// has to render is crawled less and later. So React runs at build time only,
// and the output carries no <script> at all beyond JSON-LD data.
//
// Script-free is also why theming is `prefers-color-scheme` only rather than
// the app's inline localStorage gate. An inline script would need its sha256
// in the CSP (public/_headers has no 'unsafe-inline' in script-src) and a
// wrong hash there fails silently, blocking the script while the build reports
// success. A visitor arriving from a search result has no stored theme anyway.

import { Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CSS } from "./pageCss.ts";

const SITE = "https://frogconvert.xyz";

export interface Crumb { name: string; path: string }

export interface ShellOptions {
  title: string;
  description: string;
  /** Site-absolute, with trailing slash, e.g. "/convert/heic-to-jpg/". */
  path: string;
  crumbs: Crumb[];
  jsonLd: unknown[];
  /** Rendered markup for the page, after the breadcrumbs. */
  body: string;
  /** Set on pages that should not be indexed (the changelog, for instance). */
  noindex?: boolean;
}

/** `<` is escaped or a "</script>" inside a string would close the block early. */
const jsonLdText = (item: unknown) => JSON.stringify(item, null, 2).replace(/</g, "\\u003c");

function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {crumbs.map((c, i) => (
        <Fragment key={c.path}>
          {i > 0 && " \u203a "}
          {i === crumbs.length - 1 ? <span>{c.name}</span> : <a href={c.path}>{c.name}</a>}
        </Fragment>
      ))}
    </nav>
  );
}

function Document({ o }: { o: ShellOptions }) {
  const canonical = `${SITE}${o.path}`;
  const image = `${SITE}/social-preview.png`;
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: o.crumbs.map((c, i) => ({
      "@type": "ListItem", position: i + 1, name: c.name, item: `${SITE}${c.path}`,
    })),
  };

  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>{o.title}</title>
        <meta name="description" content={o.description} />
        <link rel="canonical" href={canonical} />
        <meta name="robots" content={o.noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"} />
        <link rel="icon" href="/favicon.ico" type="image/x-icon" />
        <link rel="apple-touch-icon" href="/apple-touch-icon-180.png" />
        <meta name="theme-color" content="#fafafa" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)" />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={canonical} />
        <meta property="og:site_name" content="frogConvert" />
        <meta property="og:title" content={o.title} />
        <meta property="og:description" content={o.description} />
        <meta property="og:image" content={image} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={o.title} />
        <meta name="twitter:description" content={o.description} />
        <meta name="twitter:image" content={image} />
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        {[breadcrumbLd, ...o.jsonLd].map((item, i) => (
          <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: `\n${jsonLdText(item)}\n` }} />
        ))}
      </head>
      <body>
        <header className="top">
          <a className="brand" href="/">frogConvert</a>
          <nav>
            <a href="/convert">Converter</a>
            <a href="/compress">Compress</a>
            <a href="/pdf">PDF</a>
            <a href="/docs/">Docs</a>
          </nav>
        </header>
        <main dangerouslySetInnerHTML={{ __html: `${renderToStaticMarkup(<Breadcrumbs crumbs={o.crumbs} />)}\n${o.body}` }} />
        <footer>
          <p>
            frogConvert converts files entirely in your browser. Nothing is uploaded.<br />
            <a href="https://github.com/ogfrench/frogConvert">Source on GitHub</a>{" \u00b7 "}<a href="/docs/">Documentation</a>
          </p>
        </footer>
      </body>
    </html>
  );
}

export function shell(o: ShellOptions): string {
  // Void elements without the XHTML slash, as the pages have always shipped them.
  const html = renderToStaticMarkup(<Document o={o} />).replace(/(<(?:meta|link)\b[^>]*?)\/>/g, "$1>");
  return `<!doctype html>\n${html}`;
}

export interface Question { q: string; a: string }

/** A definition-list FAQ. */
export function Faq({ items }: { items: Question[] }) {
  return (
    <>
      <h2>Common questions</h2>
      <dl className="faq">
        {items.map(i => <Fragment key={i.q}><dt>{i.q}</dt><dd>{i.a}</dd></Fragment>)}
      </dl>
    </>
  );
}

/** The FAQPage JSON-LD matching `Faq`. */
export const faqLd = (items: Question[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: items.map(i => ({
    "@type": "Question",
    name: i.q,
    acceptedAnswer: { "@type": "Answer", text: i.a },
  })),
});

/** For the docs pages, whose bodies are rendered markdown. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
