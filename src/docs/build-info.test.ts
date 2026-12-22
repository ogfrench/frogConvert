import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { DocsApp } from './DocsApp.tsx';
import { docsBuild } from './docsView.ts';
import { buildInfo } from './build-info.ts';

// A touch device, so the page has no custom cursor.
vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));

let root: Root;

beforeEach(() => {
  document.body.innerHTML = '';
  root = createRoot(document.body.appendChild(document.createElement('div')));
  flushSync(() => root.render(createElement(DocsApp, { onSelect: vi.fn() })));
});
afterEach(() => flushSync(() => root.unmount()));

const show = (opts: Parameters<typeof buildInfo>[0]) =>
  flushSync(() => docsBuild.set({ docs: [], info: buildInfo(opts) }));

// ── Tests ─────────────────────────────────────────────────────────────────

describe('build info', () => {
  it('sets document title to "Docs | <appName>"', () => {
    show({ appName: 'TestApp' });
    expect(document.title).toBe('Docs | TestApp');
  });

  it('falls back to "frogConvert" when VITE_APP_NAME is not set', () => {
    show({ appName: '' });
    expect(document.title).toBe('Docs | frogConvert');
  });

  it('sets .logo-text to the app name', () => {
    show({ appName: 'MyApp' });
    expect(document.querySelector('.logo-text')?.textContent).toBe('MyApp');
  });

  it('formats and displays the build time', () => {
    const iso = '2025-06-15T12:00:00.000Z';
    show({ buildTime: iso });
    const text = document.getElementById('build-time')?.textContent ?? '';
    // Just check it's a non-empty human-readable string (locale-dependent)
    expect(text.length).toBeGreaterThan(0);
    expect(text).not.toBe(iso); // Should be formatted, not raw ISO
  });

  it('shows a link to the GitHub commit when SHA is a real hash', () => {
    show({ commitSha: 'abc1234def' });
    const link = document.getElementById('commit-link') as HTMLAnchorElement;
    expect(link.href).toContain('abc1234def');
    expect(link.textContent).toBe('abc1234def');
  });

  it('adds "disabled" class and prevents click when SHA is "dev"', () => {
    show({ commitSha: 'dev' });
    const link = document.getElementById('commit-link') as HTMLAnchorElement;
    expect(link.classList.contains('disabled')).toBe(true);
    // Simulate click - should not navigate
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('falls back to "dev" when VITE_COMMIT_SHA is not set', () => {
    show({ commitSha: '' });
    const link = document.getElementById('commit-link') as HTMLAnchorElement;
    expect(link.classList.contains('disabled')).toBe(true);
  });

  it.each(['local', 'v3.0.0', '20250828', '123456'])(
    'shows %j as text rather than a commit link that 404s',
    (stamp) => {
      // VITE_COMMIT_SHA is passed through verbatim unless it is a full 40-char
      // SHA, so a self-hoster or a CI passing a tag lands here.
      show({ commitSha: stamp });
      const link = document.getElementById('commit-link') as HTMLAnchorElement;
      expect(link.textContent).toBe(stamp);
      expect(link.getAttribute('href')).toBeNull();
      expect(link.classList.contains('disabled')).toBe(true);
    },
  );

  it.each(['b44f3ec', 'abc1234def', 'b44f3ec1a2b3c4d5e6f7089a1b2c3d4e5f607182'])(
    'links %j, which GitHub can resolve',
    (sha) => {
      show({ commitSha: sha });
      const link = document.getElementById('commit-link') as HTMLAnchorElement;
      expect(link.href).toBe(`https://github.com/ogfrench/frogConvert/commit/${sha}`);
      expect(link.classList.contains('disabled')).toBe(false);
    },
  );
});
