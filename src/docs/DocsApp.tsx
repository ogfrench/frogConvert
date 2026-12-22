import { clsx } from 'clsx';
import { useEffect, type CSSProperties } from 'react';
import { useStore } from '../components/lib/useStore.ts';
import { MoonIcon, SunIcon } from '../components/icons.tsx';
import { Button } from '../components/ui/button.tsx';
import { CustomCursor } from '../components/CustomCursor/CustomCursor.tsx';
import { themeStore, setTheme } from '../components/TopBar/theme.ts';
import { docsBuild, docView, sidebarOpen, toc } from './docsView.ts';
import { scrollToHeading } from './toc.ts';

function TopBar() {
  const { info } = useStore(docsBuild);
  const dark = useStore(themeStore);
  const open = useStore(sidebarOpen);
  return (
    <header id="topbar">
      <div id="topbar-left">
        <Button variant="plain" id="nav-toggle" aria-label="Toggle navigation" aria-expanded={open} aria-controls="sidebar"
          onClick={() => sidebarOpen.set(!open)}>
          <span /><span /><span />
        </Button>
        <a id="logo" href="../" className="clickable" aria-label="frogConvert home">
          <span className="logo-emoji" aria-hidden="true"><img src="../frog-emoji.webp" alt="" className="frog-emoji-img" /></span>
          <span className="logo-text">{info.appName}</span>
        </a>
        <span className="docs-badge">Docs</span>
      </div>
      <div id="topbar-right">
        <a className="topbar-btn" href="../">← App</a>
        <a className="topbar-btn" href="https://github.com/ogfrench/frogConvert" target="_blank" rel="noopener"
          aria-label="GitHub repository">GitHub</a>
        <Button variant="plain" id="theme-toggle" aria-label="Toggle theme" onClick={() => setTheme(!dark)}>
          {dark ? <SunIcon /> : <MoonIcon />}
        </Button>
      </div>
    </header>
  );
}

function Sidebar({ onSelect }: { onSelect: (file: string) => void }) {
  const { docs, info } = useStore(docsBuild);
  const active = useStore(docView).file;
  const open = useStore(sidebarOpen);
  return (
    <nav id="sidebar" className={clsx(open && 'open')} aria-label="Documentation navigation">
      <div id="sidebar-items">
        <div className="sidebar-section-label">Documentation</div>
        {docs.map(({ file, icon, label, desc }) => (
          <Button key={file} variant="plain" className={clsx('nav-item', file === active && 'active')} data-doc={file}
            aria-current={file === active ? 'page' : undefined} onClick={() => onSelect(file)}>
            <span className="nav-icon">{icon}</span>
            <span>{label}<span className="nav-desc">{desc}</span></span>
          </Button>
        ))}
      </div>
      <div id="sidebar-footer">
        <div id="sidebar-footer-label">Build Info</div>
        <div id="build-time">{info.time}</div>
        <div id="build-sha">
          <a id="commit-link" className={clsx(!info.commitUrl && 'disabled')} href={info.commitUrl} target="_blank" rel="noopener"
            onClick={info.commitUrl ? undefined : e => e.preventDefault()}>{info.sha}</a>
        </div>
      </div>
    </nav>
  );
}

function Document() {
  const doc = useStore(docView);
  return (
    <main id="content">
      {doc.state === 'loading' && (
        <div id="doc-placeholder"><div className="loader-spinner" /><span>Loading…</span></div>
      )}
      {doc.state === 'failed' && (
        <div id="doc-placeholder" role="alert">
          <span>⚠️ Failed to load {doc.file}</span>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--muted-foreground)' }}>{doc.reason}</span>
        </div>
      )}
      {/* Sanitized in docs.ts. React leaves the inside alone, so highlighting and diagrams can rewrite it. */}
      {doc.state === 'ready' && <div key={doc.run} id="doc-body" className="doc-entering" dangerouslySetInnerHTML={{ __html: doc.html }} />}
    </main>
  );
}

function OnThisPage() {
  const { entries, active } = useStore(toc);
  return (
    <aside id="toc" className={clsx(!entries.length && 'toc-empty')}>
      <div id="toc-title">On this page</div>
      <nav id="toc-list" aria-labelledby="toc-title">
        {entries.map((e, i) => (
          <a key={e.id} className={clsx('toc-link', e.id === active && 'active')} href={`#${e.id}`}
            data-depth={e.depth3 ? '3' : undefined} style={{ '--toc-index': i } as CSSProperties}
            onClick={ev => { ev.preventDefault(); scrollToHeading(e.id); }}>{e.text}</a>
        ))}
      </nav>
    </aside>
  );
}

/** The documentation page. Rendered into docs/index.html by the build and hydrated by docs.ts. */
export function DocsApp({ onSelect }: { onSelect: (file: string) => void }) {
  const open = useStore(sidebarOpen);
  const { appName } = useStore(docsBuild).info;
  useEffect(() => { document.title = `Docs | ${appName}`; }, [appName]);
  return (
    <>
      <TopBar />
      <div id="sidebar-overlay" className={clsx(open && 'visible')} onClick={() => sidebarOpen.set(false)} />
      <div id="layout">
        <Sidebar onSelect={onSelect} />
        <Document />
        <OnThisPage />
      </div>
      <CustomCursor />
    </>
  );
}
