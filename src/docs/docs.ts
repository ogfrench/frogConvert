import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { hydrateRoot } from 'react-dom/client';
import { initTheme } from "../components/TopBar/theme.ts";
import { DocsApp } from "./DocsApp.tsx";
import { docsBuild, docView, sidebarOpen, type NavDoc } from "./docsView.ts";
import { buildToc } from "./toc.ts";
import { docLink } from "./links.ts";
import { followTheme } from "./theme.ts";
import { rerenderMermaid } from "./mermaid-renderer.ts";
import { enhanceDoc } from "./enhance.ts";
import { buildInfo } from "./build-info.ts";
import { initStaleShellRecovery } from "../pwa/staleShell.ts";

// Docs precaches its own shell, so it strands the same way the app does.
// Also disarms the inline boot handler injected into this page's <head>.
initStaleShellRecovery();

const NAV_DOCS = import.meta.env.VITE_NAV_DOCS as unknown as NavDoc[];
/** The documents that live at the repository root rather than in docs/. */
const ROOT_DOCS = ['README.md', 'CHANGELOG.md', 'SECURITY.md', 'AGENTS.md', 'SUBMODULES.md'];

flushSync(() => hydrateRoot(document.getElementById('docs-app')!, createElement(DocsApp, { onSelect: loadDoc }), {
  onRecoverableError: e => console.warn('[docs] recovered while hydrating:', e),
}));
docsBuild.set({ docs: NAV_DOCS, info: buildInfo() });
initTheme();
followTheme(() => { void rerenderMermaid(); });

// Bumped on every navigation. loadDoc now awaits dynamic imports after it has
// shown the document, so a second navigation can land mid-flight and the older
// call would otherwise replace or keep enhancing the newer document.
let loadGeneration = 0;

async function loadDoc(filename: string) {
  const generation = ++loadGeneration;
  const doc = { file: filename, run: generation };
  docView.set({ ...doc, state: 'loading' });

  try {
    const res = await fetch(`./${filename}`);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);

    // Strip YAML frontmatter (---) or HTML comment frontmatter (<!-- docs-frontmatter ... -->)
    const md = (await res.text())
      .replace(/^---\r?\n[\s\S]*?\r?\n---/, '')
      .replace(/^<!--\s*docs-frontmatter\r?\n[\s\S]*?\r?\n-->/, '')
      .trim();
    const html = DOMPurify.sanitize(await marked.parse(md));
    if (generation !== loadGeneration) return;
    // Shown before highlighting and diagramming, which are awaited: mermaid
    // measures rendered text to lay a diagram out, and the prose should not
    // wait for a ~600 KB highlighter.
    flushSync(() => docView.set({ ...doc, state: 'ready', html }));
    const docBody = document.getElementById('doc-body')!;

    // In-repo links are written for GitHub: open ours here, send the rest there.
    const known = NAV_DOCS.map(d => d.file);
    docBody.querySelectorAll<HTMLAnchorElement>('a[href]').forEach(a => {
      const link = docLink(a.getAttribute('href')!, filename, known, ROOT_DOCS);
      if (!link) return;
      if ('url' in link) { a.href = link.url; return; }
      a.href = `#${link.doc}`;
      a.addEventListener('click', e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        void loadDoc(link.doc).then(() => document.getElementById(link.anchor)?.scrollIntoView());
      });
    });

    // Open external links in new tab
    docBody.querySelectorAll<HTMLAnchorElement>('a[href^="http://"], a[href^="https://"]').forEach(a => {
      a.target = '_blank';
      a.rel = 'noopener';
    });

    buildToc(docBody);

    window.scrollTo({ top: 0 });
    history.replaceState(null, '', `#${filename}`);

    await enhanceDoc(docBody, () => generation === loadGeneration);
  } catch (err: unknown) {
    if (generation !== loadGeneration) return;
    docView.set({ ...doc, state: 'failed', reason: err instanceof Error ? err.message : String(err) });
  }

  if (window.innerWidth <= 768) sidebarOpen.set(false);
}

// ── Initial load from URL hash or default ──
const initialDoc = NAV_DOCS.some(d => d.file === location.hash.slice(1))
  ? location.hash.slice(1)
  : 'README.md';
loadDoc(initialDoc);

// Don't register the SW from the docs entrypoint. Manifest scope is "/", so
// installing here would claim docs tabs, prompt them to "reload for new
// version", and serve precached docs/index.html that's not always in sync
// with the latest markdown.
