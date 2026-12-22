/** The docs sidebar list and the "On this page" list. */
export interface NavDoc { file: string; icon: string; label: string; desc: string }

export function DocList({ docs, active, onSelect }: { docs: NavDoc[]; active: string; onSelect: (file: string) => void }) {
    return (
        <>
            <div className="sidebar-section-label">Documentation</div>
            {docs.map(({ file, icon, label, desc }) => (
                <button key={file} className={`nav-item${file === active ? " active" : ""}`} data-doc={file} onClick={() => onSelect(file)}>
                    <span className="nav-icon">{icon}</span>
                    <span>{label}<span className="nav-desc">{desc}</span></span>
                </button>
            ))}
        </>
    );
}

export interface TocEntry { id: string; text: string; depth3: boolean }

export function TocList({ entries, active, onSelect }: { entries: TocEntry[]; active: string; onSelect: (id: string) => void }) {
    return (
        <>
            {entries.map((e, i) => (
                <a key={e.id} className={`toc-link${e.id === active ? " active" : ""}`} href={`#${e.id}`}
                    data-depth={e.depth3 ? "3" : undefined} style={{ "--toc-index": i } as React.CSSProperties}
                    onClick={ev => { ev.preventDefault(); onSelect(e.id); }}>{e.text}</a>
            ))}
        </>
    );
}
