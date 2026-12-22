import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { DocsApp } from './DocsApp.tsx';
import { docsBuild, docView, sidebarOpen, type NavDoc } from './docsView.ts';

// A touch device, so the page has no custom cursor.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));

let root: Root;

beforeEach(() => {
  document.body.innerHTML = '';
  sidebarOpen.set(false);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => flushSync(() => root.unmount()));

function show(docs: NavDoc[], onSelect: (file: string) => void = vi.fn()) {
  docsBuild.set({ ...docsBuild.get(), docs });
  flushSync(() => root.render(createElement(DocsApp, { onSelect })));
}
const setActiveDoc = (file: string) => flushSync(() => docView.set({ file, run: 1, state: 'loading' }));

// ── Tests ────────────────────────────────────────────────────────────────────

describe('the sidebar', () => {
  it('creates a nav button for each doc entry', () => {
    const docs = [
      { file: 'README.md', icon: '📖', label: 'README', desc: 'Overview' },
      { file: 'CONTRIBUTING.md', icon: '🤝', label: 'Contributing', desc: 'How to contribute' },
    ];
    show(docs, vi.fn());
    const buttons = document.querySelectorAll('.nav-item');
    expect(buttons).toHaveLength(2);
  });

  it('sets data-doc attribute on each button', () => {
    const docs = [{ file: 'guide.md', icon: '📝', label: 'Guide', desc: '' }];
    show(docs, vi.fn());
    const btn = document.querySelector('[data-doc="guide.md"]');
    expect(btn).not.toBeNull();
  });

  it('renders icon and label text in each button', () => {
    const docs = [{ file: 'guide.md', icon: '📝', label: 'Guide', desc: 'A description' }];
    show(docs, vi.fn());
    const btn = document.querySelector('[data-doc="guide.md"]') as HTMLElement;
    expect(btn.querySelector('.nav-icon')?.textContent).toBe('📝');
    expect(btn.textContent).toContain('Guide');
    expect(btn.textContent).toContain('A description');
  });

  it('calls the onSelect callback when a button is clicked', () => {
    const onSelect = vi.fn();
    const docs = [{ file: 'guide.md', icon: '📝', label: 'Guide', desc: '' }];
    show(docs, onSelect);
    (document.querySelector('[data-doc="guide.md"]') as HTMLElement).click();
    expect(onSelect).toHaveBeenCalledWith('guide.md');
  });

  it('adds a "Documentation" section label above the nav items', () => {
    show([], vi.fn());
    const label = document.querySelector('.sidebar-section-label');
    expect(label?.textContent).toBe('Documentation');
  });

  it('toggles sidebar open/closed when nav-toggle is clicked', () => {
    show([], vi.fn());
    const sidebar = document.getElementById('sidebar')!;
    const toggle = document.getElementById('nav-toggle')!;
    flushSync(() => toggle.click());
    expect(sidebar.classList.contains('open')).toBe(true);
    flushSync(() => toggle.click());
    expect(sidebar.classList.contains('open')).toBe(false);
  });

  it('closes sidebar when overlay is clicked', () => {
    show([], vi.fn());
    const sidebar = document.getElementById('sidebar')!;
    const toggle = document.getElementById('nav-toggle')!;
    const overlay = document.getElementById('sidebar-overlay')!;
    flushSync(() => toggle.click()); // open first
    expect(sidebar.classList.contains('open')).toBe(true);
    flushSync(() => overlay.click());
    expect(sidebar.classList.contains('open')).toBe(false);
  });
});

describe('the open document', () => {
  it('adds "active" class to the matching nav button', () => {
    const docs = [
      { file: 'a.md', icon: '📝', label: 'A', desc: '' },
      { file: 'b.md', icon: '📝', label: 'B', desc: '' },
    ];
    show(docs, vi.fn());
    setActiveDoc('a.md');
    expect(document.querySelector('[data-doc="a.md"]')?.classList.contains('active')).toBe(true);
    expect(document.querySelector('[data-doc="b.md"]')?.classList.contains('active')).toBe(false);
  });

  it('removes "active" from the previously active button', () => {
    const docs = [
      { file: 'a.md', icon: '📝', label: 'A', desc: '' },
      { file: 'b.md', icon: '📝', label: 'B', desc: '' },
    ];
    show(docs, vi.fn());
    setActiveDoc('a.md');
    setActiveDoc('b.md');
    expect(document.querySelector('[data-doc="a.md"]')?.classList.contains('active')).toBe(false);
    expect(document.querySelector('[data-doc="b.md"]')?.classList.contains('active')).toBe(true);
  });
});

describe('closing the sidebar', () => {
  it('removes "open" and "visible" classes from sidebar and overlay', () => {
    show([]);
    const sidebar = document.getElementById('sidebar')!;
    const overlay = document.getElementById('sidebar-overlay')!;
    flushSync(() => sidebarOpen.set(true));
    expect(sidebar.classList.contains('open')).toBe(true);
    expect(overlay.classList.contains('visible')).toBe(true);
    flushSync(() => sidebarOpen.set(false));
    expect(sidebar.classList.contains('open')).toBe(false);
    expect(overlay.classList.contains('visible')).toBe(false);
  });
});
