import { toc, type TocEntry } from './docsView.ts';

let observer: IntersectionObserver | null = null;

function slugify(text: string): string {
  return text.toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function scrollToHeading(id: string) {
  const h = document.getElementById(id);
  if (!h) return;
  const topbarH = document.getElementById('topbar')?.offsetHeight ?? 0;
  const top = h.getBoundingClientRect().top + window.scrollY - topbarH - 8;
  window.scrollTo({ top, behavior: 'smooth' });
}

export function buildToc(docBody: HTMLElement) {
  if (observer) { observer.disconnect(); observer = null; }

  const headings = [...docBody.querySelectorAll('h2, h3')] as HTMLElement[];

  // Stable ids; headings with no sluggifiable text get no entry.
  const slugCounts: Record<string, number> = {};
  const entries: TocEntry[] = [];
  const byId = new Map<string, HTMLElement>();
  headings.forEach(h => {
    const base = slugify(h.textContent ?? '');
    if (!base) return;
    // "Foo", "Foo", "Foo 2" must not give two headings the id "foo-2".
    let id = base;
    for (let n = slugCounts[base] ?? 1; byId.has(id); ) id = `${base}-${++n}`;
    slugCounts[base] = Number(id.slice(base.length + 1)) || 1;
    h.id = id;
    entries.push({ id: h.id, text: h.textContent ?? '', depth3: h.tagName === 'H3' });
    byId.set(h.id, h);
  });

  toc.set({ entries, active: '' });
  if (entries.length === 0) return;

  // Highlight the heading being read.
  observer = new IntersectionObserver(
    seen => seen.forEach(entry => { if (entry.isIntersecting) toc.set({ entries, active: entry.target.id }); }),
    { rootMargin: '-80px 0px -70% 0px', threshold: 0 }
  );
  byId.forEach(h => observer!.observe(h));
}
