/**
 * The PDF editor's grids of cards. Sortable moves the cards while one is being
 * dragged and the workspace puts them back, so React always owns the order.
 */
import { memo, useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { clsx } from "clsx";
import type { PageEntry, SourceFile } from "../../tools/types.ts";
import { mockBlankPageThumb } from "../../tools/pdfThumbnails.ts";
import { formatBytes } from "../utils/index.ts";
import { showToast } from "../Toast/Toast.tsx";
import { CheckIcon, PlusIcon, RotateCwIcon, XIcon } from "../icons.tsx";
import { useTouchUi } from "../lib/useTouchUi.ts";
import { Button } from "../ui/button.tsx";
import { selectedOrgIndices, session, wmBadgeText, wmIsSelected, wmKey } from "./pdfSession.ts";
import { registerPreview } from "./watermarkPreview.ts";

const noMenu = (e: MouseEvent) => e.preventDefault();
const isActivation = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";
const letter = (fileIdx: number) => String.fromCharCode(65 + (fileIdx % 26));

/** `rotation` turns the short way, so an undo does not spin three quarters round. */
function Thumb({ className, src, alt = "", rotation = 0 }: {
    className: string; src?: string | null; alt?: string; rotation?: number;
}) {
    const [angle, setAngle] = useState<number>(rotation);
    const turn = ((rotation - angle) % 360 + 540) % 360 - 180;
    if (turn) setAngle(angle + turn);
    return (
        <div className={clsx(className, !src && "ws-skeleton")}>
            {/* Written in full: dropping it at 360 would spin the page back. */}
            {src && <img src={src} alt={alt} draggable={false} style={angle ? { transform: `rotate(${angle}deg)` } : undefined} />}
        </div>
    );
}

// --- Dropzone --------------------------------------------------------------

export function Dropzone({ text, multi, className, onPick, onFiles }: {
    text: string; multi: boolean; className?: string;
    onPick: (multi: boolean) => void; onFiles: (files: File[]) => void;
}) {
    const [drag, setDrag] = useState<"drag-over" | "drag-reject" | null>(null);
    const touch = useTouchUi();
    return (
        <div className={clsx("ws-dropzone", className, drag)} role="button" aria-label={text} tabIndex={0}
            onClick={() => onPick(multi)}
            onKeyDown={e => { if (!isActivation(e)) return; e.preventDefault(); onPick(multi); }}
            onDragOver={(e: DragEvent) => {
                e.preventDefault();
                const items = Array.from(e.dataTransfer?.items ?? []);
                setDrag(items.length > 0 && items.every(i => i.type && i.type !== "application/pdf") ? "drag-reject" : "drag-over");
            }}
            onDragLeave={() => setDrag(null)}
            onDrop={(e: DragEvent) => {
                e.preventDefault();
                setDrag(null);
                const pdfs = Array.from(e.dataTransfer?.files ?? [])
                    .filter(f => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
                if (!pdfs.length) { showToast("That's not a PDF. Drop a .pdf to edit it here.", "warn", 8000); return; }
                onFiles(multi ? pdfs : [pdfs[0]]);
            }}>
            <p className="upload-text">{text}</p>
            <p className="upload-hint">{touch ? "or tap to browse" : "or click to browse"}</p>
        </div>
    );
}

export type DropzoneActions = Pick<Parameters<typeof Dropzone>[0], "onPick" | "onFiles">;

/** Runs `attach` on the grid element for as long as it is on screen. */
export type AttachGrid = (grid: HTMLElement) => () => void;

function useGrid(attach: AttachGrid): RefObject<HTMLDivElement | null> {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => attach(ref.current!), [attach]);
    return ref;
}

/** Calls `onNear` once for each card that comes near the screen. `order` changes when the cards do. */
function useCardsNearScreen(grid: RefObject<HTMLElement | null>, order: string, onNear: (index: number) => void, options?: IntersectionObserverInit) {
    useEffect(() => {
        const cards = [...grid.current!.querySelectorAll<HTMLElement>("[data-page-idx], [data-wm-flat-idx]")];
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                observer.unobserve(entry.target);
                onNear(cards.indexOf(entry.target as HTMLElement));
            }
        }, options);
        cards.forEach(card => observer.observe(card));
        return () => observer.disconnect();
    }, [order]);
}

// --- Merge -----------------------------------------------------------------

export interface FileCardActions {
    attach: AttachGrid;
    toggle: (file: SourceFile) => void;
    remove: (file: SourceFile) => void;
}

const FileCard = memo(function FileCard({ file, badge, selected, thumb, away, actions }: {
    file: SourceFile; badge?: string; selected: boolean; thumb: string | null; away: boolean; actions: FileCardActions;
}) {
    const onCard = (e: { target: EventTarget }) => !(e.target as HTMLElement).closest(".ws-file-remove");
    return (
        <div className={clsx("ws-file-card", selected && "ws-file-selected", away && "ws-multi-drag-hidden")}
            data-file-id={file.id} onContextMenu={noMenu}
            onClick={e => { if (onCard(e)) actions.toggle(file); }}>
            <div className="ws-file-hit" role="button" tabIndex={0} aria-label={file.name} aria-pressed={selected}
                onKeyDown={e => { if (!isActivation(e)) return; e.preventDefault(); actions.toggle(file); }}>
            <span className="ws-file-check floating-card-surface" aria-hidden="true"><CheckIcon size="0.75rem" /></span>
            <div className="ws-file-thumb-wrap"><Thumb className="ws-file-thumb" src={thumb} /></div>
            {badge && <span className="ws-file-badge floating-card-surface">{badge}</span>}
            <div className="ws-file-info">
                <span className="ws-file-name" title={file.name}>{file.name}</span>
                <span className="ws-file-meta">{file.pageCount} page{file.pageCount !== 1 ? "s" : ""} · {formatBytes(file.size)}</span>
            </div>
            </div>
            <Button variant="icon" className="ws-hover-reveal ws-file-remove floating-card-surface" aria-label="Remove"
                onClick={() => actions.remove(file)}><XIcon /></Button>
        </div>
    );
});

/** `away` holds the cards that travel with the one being dragged. */
export function FileCards({ actions, dropzone, away }: {
    actions: FileCardActions; dropzone: DropzoneActions; away?: ReadonlySet<number>;
}) {
    const { files, selectedFiles } = session;
    return (
        <div ref={useGrid(actions.attach)} className="ws-file-cards">
            {files.map((file, i) => (
                <FileCard key={file.id} file={file} badge={files.length > 1 ? letter(i) : undefined} selected={selectedFiles.has(file.id)}
                    thumb={file.firstPageThumb} away={!!away?.has(file.id)} actions={actions} />
            ))}
            <Dropzone key="add" text="Drop more PDFs" multi className="ws-file-card" {...dropzone} />
        </div>
    );
}

// --- Organize --------------------------------------------------------------

function pageBadge(page: PageEntry): string {
    if (page.type === "blank") return "Blank";
    if (session.files.length <= 1) return String(page.sourcePageNum);
    return `${letter(session.files.findIndex(f => f.id === page.sourceFileId))}${page.sourcePageNum}`;
}

export interface PageCardActions {
    attach: AttachGrid;
    toggle: (idx: number, shift: boolean, ctrl: boolean) => void;
    insert: (idx: number) => void;
    insertBeside: (side: "before" | "after") => void;
    move: (dir: "up" | "down") => void;
    remove: (idx: number) => void;
    rotate: (page: PageEntry) => void;
    nearScreen: (idx: number) => void;
    keyboardMode: (on: boolean) => void;
}

const PageSlot = memo(function PageSlot({ page, idx, badge, thumb, rotation, selected, first, last, away, dragging, actions }: {
    page: PageEntry; idx: number; badge: string; thumb: string | null; rotation: number;
    selected: boolean; first: boolean; last: boolean; away: boolean; dragging: boolean; actions: PageCardActions;
}) {
    const name = page.type === "blank" ? "Blank page" : `Page ${page.sourcePageNum}`;
    // The buttons on a card keep their own clicks, Enter and Space.
    const onCard = (e: { target: EventTarget }) => !(e.target as HTMLElement).closest("button");
    return (
        <div className={clsx("ws-page-slot", away && "ws-multi-drag-hidden")} data-page-id={page.pageId}>
            <Button variant="plain" className="ws-page-insert" aria-label="Insert blank page" data-insert-at={idx} style={dragging ? { display: "none" } : undefined}
                onClick={() => actions.insert(idx)}><PlusIcon /></Button>
            <div className={clsx("ws-page-card", selected && "ws-page-selected", first && "ws-first-selected", last && "ws-last-selected")}
                data-page-idx={idx} role="checkbox" tabIndex={0} aria-label={name} aria-checked={selected} onContextMenu={noMenu}
                onClick={e => { if (onCard(e)) actions.toggle(idx, e.shiftKey, e.ctrlKey || e.metaKey); }}
                onKeyDown={e => {
                    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && session.selected.size) {
                        e.preventDefault();
                        actions.move(e.key === "ArrowUp" ? "up" : "down");
                    } else if (isActivation(e) && onCard(e)) {
                        e.preventDefault();
                        actions.toggle(idx, e.shiftKey, e.ctrlKey || e.metaKey);
                    }
                }}>
                <Thumb className="ws-page-thumb" src={page.type === "blank" ? mockBlankPageThumb() : thumb} alt={name}
                    rotation={page.type === "blank" ? 0 : rotation} />
                <span className="ws-page-check floating-card-surface" aria-hidden="true"><CheckIcon size="0.75rem" /></span>
                <span className="ws-page-badge floating-card-surface">{badge}{rotation !== 0 && <> <RotateCwIcon /></>}</span>
                <Button variant="plain" className="ws-page-plus ws-page-plus-before" aria-label="Insert blank page before selection"
                    onClick={() => actions.insertBeside("before")}><PlusIcon /></Button>
                <Button variant="plain" className="ws-page-plus ws-page-plus-after" aria-label="Insert blank page after selection"
                    onClick={() => actions.insertBeside("after")}><PlusIcon /></Button>
                <Button variant="icon" className="ws-hover-reveal ws-page-delete floating-card-surface" aria-label="Delete"
                    onClick={() => actions.remove(idx)}><XIcon /></Button>
                <Button variant="icon" className="ws-hover-reveal ws-page-rotate floating-card-surface" aria-label="Rotate"
                    onClick={() => actions.rotate(page)}><RotateCwIcon /></Button>
            </div>
        </div>
    );
});

const MODE_KEYS = ["Enter", " ", "Tab"];

export function PageCards({ actions, dropzone, away }: {
    actions: PageCardActions; dropzone: DropzoneActions; away?: ReadonlySet<number>;
}) {
    const { pages, selected } = session;
    const grid = useGrid(actions.attach);
    useCardsNearScreen(grid, pages.map(p => p.pageId).join(), actions.nearScreen);
    const chosen = selectedOrgIndices();
    return (
        <div ref={grid} className="ws-page-cards"
            onPointerDown={(_: PointerEvent) => actions.keyboardMode(false)}
            onKeyDownCapture={e => { if (e.key.startsWith("Arrow") || MODE_KEYS.includes(e.key)) actions.keyboardMode(true); }}>
            {pages.map((page, idx) => (
                <PageSlot key={page.pageId} page={page} idx={idx} badge={pageBadge(page)} thumb={page.thumbnail} rotation={page.rotation}
                    selected={selected.has(page.pageId)} first={idx === chosen[0]} last={idx === chosen[chosen.length - 1]}
                    away={!!away?.has(page.pageId)} dragging={!!away} actions={actions} />
            ))}
            <Button key="trailing" variant="plain" className="ws-page-insert-trailing" aria-label="Insert blank page at end" data-insert-at="end"
                onClick={() => actions.insert(pages.length)}><PlusIcon /></Button>
            <Dropzone key="add" text="Drop more PDFs" multi className="ws-page-card" {...dropzone} />
        </div>
    );
}

// --- Watermark -------------------------------------------------------------

export interface WatermarkCardActions {
    toggle: (idx: number, shift: boolean) => void;
    nearScreen: (idx: number) => void;
}

const WatermarkCard = memo(function WatermarkCard({ id, idx, badge, selected, actions }: {
    id: string; idx: number; badge: string; selected: boolean; actions: WatermarkCardActions;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [drawn, setDrawn] = useState(false);
    useEffect(() => registerPreview(id, { canvas: canvas.current!, onDrawn: () => setDrawn(true) }), [id]);
    return (
        <div className={clsx("ws-page-card ws-wm-page-card", selected && "ws-page-selected")} data-wm-flat-idx={idx}
            role="button" tabIndex={0} aria-label={`Page ${badge}`} aria-pressed={selected} onContextMenu={noMenu}
            onClick={e => actions.toggle(idx, e.shiftKey)}
            onKeyDown={e => { if (!isActivation(e)) return; e.preventDefault(); actions.toggle(idx, e.shiftKey); }}>
            <span className="ws-wm-watermarked-tag floating-card-surface" aria-hidden="true">Watermarked</span>
            <div className="ws-page-thumb-wrap">
                <div className={clsx("ws-page-thumb", !drawn && "ws-skeleton")}><canvas ref={canvas} /></div>
            </div>
            <span className="ws-page-badge floating-card-surface" aria-hidden="true">{badge}</span>
        </div>
    );
});

/** `plain` while there is no text to stamp. */
export function WatermarkCards({ actions, dropzone, plain }: { actions: WatermarkCardActions; dropzone: DropzoneActions; plain: boolean }) {
    const pages = session.wmFlatPages;
    const grid = useRef<HTMLDivElement>(null);
    useCardsNearScreen(grid, pages.map(wmKey).join(), actions.nearScreen, { rootMargin: "200px" });
    return (
        <div ref={grid} className={clsx("ws-wm-page-grid", plain && "ws-wm-no-overlay")}>
            {pages.map((entry, idx) => (
                <WatermarkCard key={wmKey(entry)} id={wmKey(entry)} idx={idx} badge={wmBadgeText(idx)} selected={wmIsSelected(idx)} actions={actions} />
            ))}
            <Dropzone key="add" text="Drop more PDFs" multi className="ws-page-card ws-wm-page-card" {...dropzone} />
        </div>
    );
}
