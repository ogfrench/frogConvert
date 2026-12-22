/**
 * The cards inside the PDF editor's grids. The grid elements themselves belong
 * to the workspace, which hangs Sortable and its delegated listeners on them.
 * Selection classes are set by the workspace, so no className here depends on
 * selection, and thumbnails and canvases go into hosts React leaves empty.
 */
import { useLayoutEffect, useRef, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { PageEntry, SourceFile } from "../../tools/types.ts";
import { mockBlankPageThumb } from "../../tools/pdfThumbnails.ts";
import { isTouchUi } from "../../core/utils/touchUi.ts";
import { formatBytes } from "../utils/index.ts";
import { showToast } from "../Toast/Toast.tsx";
import { Icons } from "../icons.ts";
import { session, wmBadgeText } from "./pdfSession.ts";
import { setThumb } from "./setThumb.ts";

const html = (markup: string) => ({ __html: markup });
const noMenu = (e: MouseEvent) => e.preventDefault();
const isActivation = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";

/** `rotation` turns the short way, so an undo does not spin three quarters round. */
function Thumb({ className, src, alt, rotation = 0, loading = !src }: {
    className: string; src?: string | null; alt?: string; rotation?: number; loading?: boolean;
}) {
    const host = useRef<HTMLDivElement>(null);
    const angle = useRef(rotation);
    useLayoutEffect(() => {
        angle.current += ((rotation - angle.current) % 360 + 540) % 360 - 180;
        const img = host.current!.querySelector("img");
        // Written in full: dropping it at 360 would spin the page back.
        if (img) img.style.transform = angle.current ? `rotate(${angle.current}deg)` : "";
    }, [rotation]);
    useLayoutEffect(() => {
        if (!src) return;
        // Replacing a thumbnail already on screen would skip its turn.
        const shown = host.current!.querySelector("img")?.getAttribute("src");
        if (shown === src) host.current!.classList.remove("ws-skeleton");
        else setThumb(host.current!, src, { alt, rotation: angle.current });
    }, [src, alt]);
    return <div ref={host} className={`${className}${loading ? " ws-skeleton" : ""}`} />;
}

// --- Dropzone --------------------------------------------------------------

export function Dropzone({ text, multi, className = "", onPick, onFiles }: {
    text: string; multi: boolean; className?: string;
    onPick: (multi: boolean) => void; onFiles: (files: File[]) => void;
}) {
    const mark = (zone: Element, state: "drag-over" | "drag-reject" | null) => {
        zone.classList.toggle("drag-over", state === "drag-over");
        zone.classList.toggle("drag-reject", state === "drag-reject");
    };
    return (
        <div className={`ws-dropzone${className ? ` ${className}` : ""}`} role="button" aria-label={text} tabIndex={0}
            onClick={() => onPick(multi)}
            onKeyDown={e => { if (!isActivation(e)) return; e.preventDefault(); onPick(multi); }}
            onDragOver={(e: DragEvent) => {
                e.preventDefault();
                const items = Array.from(e.dataTransfer?.items ?? []);
                const rejecting = items.length > 0 && items.every(i => i.type && i.type !== "application/pdf");
                mark(e.currentTarget, rejecting ? "drag-reject" : "drag-over");
            }}
            onDragLeave={e => mark(e.currentTarget, null)}
            onDrop={(e: DragEvent) => {
                e.preventDefault();
                mark(e.currentTarget, null);
                const pdfs = Array.from(e.dataTransfer?.files ?? [])
                    .filter(f => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
                if (!pdfs.length) { showToast("That's not a PDF. Drop a .pdf to edit it here.", "warn", 8000); return; }
                onFiles(multi ? pdfs : [pdfs[0]]);
            }}>
            <p className="upload-text">{text}</p>
            <p className="upload-hint">{isTouchUi() ? "or tap to browse" : "or click to browse"}</p>
        </div>
    );
}

export type DropzoneActions = Pick<Parameters<typeof Dropzone>[0], "onPick" | "onFiles">;

// --- Merge -----------------------------------------------------------------

export function FileCards({ toggle, remove, dropzone }: {
    toggle: (file: SourceFile) => void; remove: (file: SourceFile) => void; dropzone: DropzoneActions;
}) {
    const { files } = session;
    return (
        <>
            {files.map((sf, i) => (
                <div key={sf.id} className="ws-file-card" data-file-id={sf.id} role="button" tabIndex={0} aria-label={sf.name}
                    onContextMenu={noMenu}
                    onClick={e => { if (!(e.target as HTMLElement).closest(".ws-file-remove")) toggle(sf); }}>
                    <span className="ws-file-check floating-card-surface" aria-hidden="true" dangerouslySetInnerHTML={html(Icons.check("0.75rem"))} />
                    <div className="ws-file-thumb-wrap"><Thumb className="ws-file-thumb" src={sf.firstPageThumb} /></div>
                    {files.length > 1 && <span className="ws-file-badge floating-card-surface">{String.fromCharCode(65 + (i % 26))}</span>}
                    <div className="ws-file-info">
                        <span className="ws-file-name" title={sf.name}>{sf.name}</span>
                        <span className="ws-file-meta">{sf.pageCount} page{sf.pageCount !== 1 ? "s" : ""} · {formatBytes(sf.size)}</span>
                    </div>
                    <button className="icon-btn ws-hover-reveal ws-file-remove floating-card-surface" aria-label="Remove"
                        dangerouslySetInnerHTML={html(Icons.x())}
                        onClick={e => { e.stopPropagation(); remove(sf); }} />
                </div>
            ))}
            <Dropzone key="add" text="Drop more PDFs" multi className="ws-file-card" {...dropzone} />
        </>
    );
}

// --- Organize --------------------------------------------------------------

function pageBadge(page: PageEntry): string {
    if (page.type === "blank") return "Blank";
    if (session.files.length <= 1) return String(page.sourcePageNum);
    const fileIdx = session.files.findIndex(f => f.id === page.sourceFileId);
    return `${String.fromCharCode(65 + (fileIdx % 26))}${page.sourcePageNum}`;
}

export interface PageCardActions {
    insertBeside: (side: "before" | "after") => void;
    remove: (idx: number) => void;
    rotate: (page: PageEntry) => void;
}

export function PageCards({ actions, dropzone }: { actions: PageCardActions; dropzone: DropzoneActions }) {
    const stop = (e: MouseEvent, run: () => void) => { e.stopPropagation(); run(); };
    return (
        <>
            {session.pages.map((page, idx) => {
                const blank = page.type === "blank";
                const badge = pageBadge(page);
                return (
                    <div key={page.pageId} className="ws-page-slot">
                        <button className="ws-page-insert" aria-label="Insert blank page" data-insert-at={idx}
                            dangerouslySetInnerHTML={html(Icons.plus())} />
                        <div className="ws-page-card" data-page-idx={idx} role="checkbox" tabIndex={0}
                            aria-label={blank ? "Blank page" : `Page ${page.sourcePageNum}`} onContextMenu={noMenu}>
                            <Thumb className="ws-page-thumb" rotation={blank ? 0 : page.rotation}
                                src={blank ? mockBlankPageThumb() : page.thumbnail}
                                alt={blank ? "Blank page" : `Page ${page.sourcePageNum}`} />
                            <span className="ws-page-check floating-card-surface" aria-hidden="true" dangerouslySetInnerHTML={html(Icons.check("0.75rem"))} />
                            <span className="ws-page-badge floating-card-surface"
                                dangerouslySetInnerHTML={html(page.rotation ? `${badge} ${Icons.rotateCw()}` : badge)} />
                            <button className="ws-page-plus ws-page-plus-before" aria-label="Insert blank page before selection"
                                dangerouslySetInnerHTML={html(Icons.plus())} onClick={e => stop(e, () => actions.insertBeside("before"))} />
                            <button className="ws-page-plus ws-page-plus-after" aria-label="Insert blank page after selection"
                                dangerouslySetInnerHTML={html(Icons.plus())} onClick={e => stop(e, () => actions.insertBeside("after"))} />
                            <button className="icon-btn ws-hover-reveal ws-page-delete floating-card-surface" aria-label="Delete"
                                dangerouslySetInnerHTML={html(Icons.x())} onClick={e => stop(e, () => actions.remove(idx))} />
                            <button className="icon-btn ws-hover-reveal ws-page-rotate floating-card-surface" aria-label="Rotate"
                                dangerouslySetInnerHTML={html(Icons.rotateCw())} onClick={e => stop(e, () => actions.rotate(page))} />
                        </div>
                    </div>
                );
            })}
            <button key="trailing" className="ws-page-insert-trailing" aria-label="Insert blank page at end" data-insert-at="end"
                dangerouslySetInnerHTML={html(Icons.plus())} />
            <Dropzone key="add" text="Drop more PDFs" multi className="ws-page-card" {...dropzone} />
        </>
    );
}

// --- Watermark -------------------------------------------------------------

export function WatermarkCards({ toggle, dropzone }: {
    toggle: (idx: number, shift: boolean) => void; dropzone: DropzoneActions;
}) {
    return (
        <>
            {session.wmFlatPages.map((entry, idx) => (
                <div key={`${entry.fileId}:${entry.pageNum}`} className="ws-page-card ws-wm-page-card" data-wm-flat-idx={idx}
                    role="button" tabIndex={0} aria-label={`Page ${wmBadgeText(idx)}`} onContextMenu={noMenu}
                    onClick={e => toggle(idx, e.shiftKey)}
                    onKeyDown={e => { if (!isActivation(e)) return; e.preventDefault(); toggle(idx, e.shiftKey); }}>
                    <span className="ws-wm-watermarked-tag floating-card-surface" aria-hidden="true">Watermarked</span>
                    <div className="ws-page-thumb-wrap"><div className="ws-page-thumb ws-skeleton" /></div>
                    <span className="ws-page-badge floating-card-surface" aria-hidden="true">{wmBadgeText(idx)}</span>
                </div>
            ))}
            <Dropzone key="add" text="Drop more PDFs" multi className="ws-page-card ws-wm-page-card" {...dropzone} />
        </>
    );
}
