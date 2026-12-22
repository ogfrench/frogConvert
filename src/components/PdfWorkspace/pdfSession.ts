/**
 * The PDF editor's working state and the rules that keep it consistent: the
 * shared file pool, the Organize pages and selection, undo history and the
 * watermark page selection. No DOM here; the views read this and repaint.
 */
import type { PageEntry, SourceFile } from "../../tools/types.ts";
import { getNextPageId } from "../../tools/types.ts";
import { WATERMARK_DEFAULTS } from "../../tools/pdfWatermark.ts";

export type Tool = "merge" | "organize" | "watermark";

export interface WmSettings {
    text: string;
    fontSize: number;
    colorHex: string;
    opacity: number;        // 0-1
    rotation: number;       // degrees
    repeat: boolean;
}

export const WM_DEFAULTS: WmSettings = {
    text: "CONFIDENTIAL",
    fontSize: WATERMARK_DEFAULTS.fontSize,
    colorHex: WATERMARK_DEFAULTS.colorHex,
    opacity: WATERMARK_DEFAULTS.opacity,
    rotation: WATERMARK_DEFAULTS.rotationDegrees,
    repeat: WATERMARK_DEFAULTS.repeat,
};

export interface WmPageEntry { fileId: number; pageNum: number; }

export const session = {
    activeTool: "merge" as Tool,
    files: [] as SourceFile[],
    /** Organize pages; persists across tab switches. */
    pages: [] as PageEntry[],
    /** Organize selection, by pageId. */
    selected: new Set<number>(),
    /** Merge selection, by file id. */
    selectedFiles: new Set<number>(),
    lastClickedIdx: -1,
    /** True once `pages` has been derived from `files`. */
    organizeInitialized: false,
    wmSettings: { ...WM_DEFAULTS } as WmSettings,
    wmFlatPages: [] as WmPageEntry[],
    // Keyed by `${fileId}:${pageNum}` so selection survives any change to
    // flat-index ordering; helpers translate between index and key.
    wmSelected: new Set<string>(),
    /** For shift-click ranges in the watermark grid. */
    wmLastClicked: -1,
    /** File ids seen at the last mutation, so added and removed files can be told apart. */
    knownFileIds: new Set<number>(),
};

/** Set by the workspace: what state changes mean for persistence and render caches. */
export const sessionHooks = {
    dirty: (_scope: "manifest" | "files"): void => {},
    flatPagesRebuilt: (): void => {},
};

/**
 * Persistence is dirty-flagged at state-mutation sites only, never inside
 * renderers. Anything new that mutates this state calls it: "files" when the
 * file list's ids or order change, "manifest" for everything else.
 */
export const markDirty = (scope: "manifest" | "files" = "manifest"): void => sessionHooks.dirty(scope);

// --- File changes ----------------------------------------------------------

/**
 * Apply a surgical delta to all per-tab state when `files` mutates:
 * - organize `pages`: drop removed-file pages, append new-file source pages at
 *   the end, leaving any user reorder/rotation/blank intact
 * - organize `selected`: drop pageIds whose underlying page is gone
 * - merge `selectedFiles`: drop ids no longer present
 * - watermark `wmSelected`: drop removed-file keys, auto-include new-file keys
 * - rebuild the watermark flat-page index
 *
 * Also drops the Organize undo history unless the caller is itself an Organize
 * action that pushed history (`keepHistory`). An undo snapshot holds the file
 * list, so undo across an add or a removal made elsewhere would silently re-add
 * or drop a file.
 */
export function onFilesMutated({ keepHistory = false } = {}): void {
    if (!keepHistory) clearHistory();
    const newFileIds = new Set(session.files.map(f => f.id));
    const removedFileIds = new Set([...session.knownFileIds].filter(id => !newFileIds.has(id)));
    const addedFiles = session.files.filter(f => !session.knownFileIds.has(f.id));

    // Skip the append before the first Organize visit, which builds the pages itself.
    if (session.organizeInitialized) {
        if (removedFileIds.size > 0) {
            session.pages = session.pages.filter(p => p.type === "blank" || !removedFileIds.has(p.sourceFileId!));
            // Blanks were inserted between pages of the documents that just left.
            // With none of those left they belong to nothing, and keeping them
            // would carry them into the next file (Replace all) or leave a
            // "0 files" grid of blanks in place of the empty state.
            if (!session.pages.some(p => p.type === "source")) session.pages = [];
        }
        for (const f of addedFiles) {
            for (let p = 1; p <= f.pageCount; p++) {
                session.pages.push({
                    type: "source",
                    sourceFileId: f.id,
                    sourcePageNum: p,
                    thumbnail: null,
                    rotation: 0,
                    originalPos: session.pages.length + 1,
                    pageId: getNextPageId(),
                });
            }
        }
    }

    syncFileDerivedState();
}

/**
 * Bring every piece of state keyed by file id in line with `files`, without
 * touching `pages`. onFilesMutated runs it after its page delta; undo/redo run
 * it alone, since a snapshot's pages already match its files and appending a
 * restored file's pages again would duplicate them.
 */
export function syncFileDerivedState(): void {
    const newFileIds = new Set(session.files.map(f => f.id));
    const removedFileIds = new Set([...session.knownFileIds].filter(id => !newFileIds.has(id)));
    const addedFiles = session.files.filter(f => !session.knownFileIds.has(f.id));

    const validPageIds = new Set(session.pages.map(p => p.pageId));
    for (const pid of session.selected) if (!validPageIds.has(pid)) session.selected.delete(pid);
    for (const id of session.selectedFiles) if (!newFileIds.has(id)) session.selectedFiles.delete(id);

    applyWmFileDelta(addedFiles, removedFileIds);

    session.knownFileIds = newFileIds;
    wmRebuildFlatPages();
    markDirty("files");
}

/** File order changed but ids did not: `selectedFiles` stays, page-derived state goes. */
export function onFilesReordered(): void {
    session.organizeInitialized = false;
    // Rebuilt from the new file order on the next Organize visit. Left in
    // place, the old pages were saved and restored as if still current.
    session.pages = [];
    session.selected.clear();
    // An undo snapshot would bring back the old order along with the old pages.
    clearHistory();
    markDirty("manifest");
}

// --- Undo / redo -----------------------------------------------------------

interface HistorySnapshot {
    pages: PageEntry[];
    selected: Set<number>;
    files: SourceFile[];
    lastClickedIdx: number;
}

export const history: HistorySnapshot[] = [];
export const redoStack: HistorySnapshot[] = [];
const HISTORY_MAX = 30;

function snapshotCurrent(): HistorySnapshot {
    return {
        pages: session.pages.map(p => ({ ...p })),
        selected: new Set(session.selected),
        files: session.files.slice(),
        lastClickedIdx: session.lastClickedIdx,
    };
}

export function clearHistory(): void {
    history.length = 0;
    redoStack.length = 0;
}

export function pushHistory(): void {
    history.push(snapshotCurrent());
    if (history.length > HISTORY_MAX) history.shift();
    // A new mutating action invalidates any pending redo branch.
    redoStack.length = 0;
    markDirty("manifest");
}

function applySnapshot(snap: HistorySnapshot): void {
    session.pages = snap.pages;
    session.selected = snap.selected;
    session.files = snap.files;
    session.lastClickedIdx = snap.lastClickedIdx;
    // The snapshot can bring back a file the action removed. Without this its
    // id stays out of knownFileIds (the next add would append its pages a
    // second time) and its bytes are never re-saved (the session no longer
    // restores).
    syncFileDerivedState();
}

/** Returns false when there is nothing to undo. */
export function undo(): boolean {
    const snap = history.pop();
    if (!snap) return false;
    redoStack.push(snapshotCurrent());
    if (redoStack.length > HISTORY_MAX) redoStack.shift();
    applySnapshot(snap);
    return true;
}

export function redo(): boolean {
    const snap = redoStack.pop();
    if (!snap) return false;
    history.push(snapshotCurrent());
    if (history.length > HISTORY_MAX) history.shift();
    applySnapshot(snap);
    return true;
}

/** Move the selected pages one step; false when already at that edge. */
export function moveSelection(dir: "up" | "down"): boolean {
    const { pages, selected } = session;
    const idxs = selectedOrgIndices();
    if (idxs.length === 0) return false;
    if (dir === "up" && idxs[0] === 0) return false;
    if (dir === "down" && idxs[idxs.length - 1] === pages.length - 1) return false;

    pushHistory();
    const moving = idxs.map(i => pages[i]);
    const kept = pages.filter(p => !selected.has(p.pageId));
    const dropAt = dir === "up" ? idxs[0] - 1 : idxs[idxs.length - 1] + 2;
    kept.splice(dropAt - idxs.filter(i => i < dropAt).length, 0, ...moving);
    pages.length = 0;
    pages.push(...kept);
    return true;
}

export function selectedOrgIndices(): number[] {
    const out: number[] = [];
    session.pages.forEach((p, i) => { if (session.selected.has(p.pageId)) out.push(i); });
    return out;
}

// --- Page ranges -----------------------------------------------------------

export function parsePageRange(text: string, max: number): Set<number> | null {
    const result = new Set<number>();
    for (const part of text.split(",").map(s => s.trim()).filter(Boolean)) {
        const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
        if (m) {
            const start = parseInt(m[1], 10), end = parseInt(m[2], 10);
            if (start < 1 || end > max || start > end) return null;
            for (let i = start; i <= end; i++) result.add(i);
        } else {
            const n = parseInt(part, 10);
            if (isNaN(n) || n < 1 || n > max) return null;
            result.add(n);
        }
    }
    return result.size > 0 ? result : null;
}

/** `sel` holds 0-based positions; the string is 1-based. */
export function setToRangeString(sel: Set<number>, total: number): string {
    if (sel.size === 0) return "";
    if (sel.size === total) return `1-${total}`;
    const sorted = [...sel].sort((a, b) => a - b);
    const ranges: string[] = [];
    let start = sorted[0], end = sorted[0];
    const flush = () => ranges.push(start === end ? String(start + 1) : `${start + 1}-${end + 1}`);
    for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] === end + 1) { end = sorted[i]; }
        else { flush(); start = sorted[i]; end = sorted[i]; }
    }
    flush();
    return ranges.join(", ");
}

// --- Watermark page selection ----------------------------------------------

export function wmKey(entry: WmPageEntry): string { return `${entry.fileId}:${entry.pageNum}`; }
const fileIdFromWmKey = (key: string): number => Number(key.slice(0, key.indexOf(":")));

export function wmIsSelected(idx: number): boolean {
    const entry = session.wmFlatPages[idx];
    return !!entry && session.wmSelected.has(wmKey(entry));
}
export function wmSelectIdx(idx: number): void {
    const entry = session.wmFlatPages[idx];
    if (entry) session.wmSelected.add(wmKey(entry));
}
export function wmDeselectIdx(idx: number): void {
    const entry = session.wmFlatPages[idx];
    if (entry) session.wmSelected.delete(wmKey(entry));
}
export function wmSelectedSize(): number {
    let n = 0;
    for (const e of session.wmFlatPages) if (session.wmSelected.has(wmKey(e))) n++;
    return n;
}
export function wmAllKeys(): Set<string> {
    return new Set(session.wmFlatPages.map(wmKey));
}

/** Page numbers (1-indexed) of `sf` that the user has selected. */
export function wmEffectivePagesFor(sf: SourceFile): number[] {
    const out: number[] = [];
    for (let p = 1; p <= sf.pageCount; p++) if (session.wmSelected.has(`${sf.id}:${p}`)) out.push(p);
    return out;
}

/** Range string view of the selection over flat-page positions (1-indexed). */
export function wmSelectedToRangeString(): string {
    const indices = new Set<number>();
    session.wmFlatPages.forEach((_, i) => { if (wmIsSelected(i)) indices.add(i); });
    return setToRangeString(indices, session.wmFlatPages.length);
}

/** "1-5, 8" over flat positions into selection keys; null if the syntax is invalid. */
export function wmParseRangeToSelection(text: string): Set<string> | null {
    const oneIndexed = parsePageRange(text, session.wmFlatPages.length);
    if (!oneIndexed) return null;
    const keys = new Set<string>();
    for (const n of oneIndexed) {
        const entry = session.wmFlatPages[n - 1];
        if (entry) keys.add(wmKey(entry));
    }
    return keys;
}

/** Drop keys for removed files; newly added files start fully selected. */
function applyWmFileDelta(addedFiles: SourceFile[], removedFileIds: Set<number>): void {
    for (const key of session.wmSelected) {
        if (removedFileIds.has(fileIdFromWmKey(key))) session.wmSelected.delete(key);
    }
    for (const f of addedFiles) {
        for (let p = 1; p <= f.pageCount; p++) session.wmSelected.add(`${f.id}:${p}`);
    }
}

/** Idempotent catch-up for mutations that did not go through onFilesMutated. */
export function wmSyncWithFiles(): void {
    const fileIds = new Set(session.files.map(f => f.id));
    const removedFileIds = new Set([...session.knownFileIds].filter(id => !fileIds.has(id)));
    const addedFiles = session.files.filter(f => !session.knownFileIds.has(f.id));
    applyWmFileDelta(addedFiles, removedFileIds);
    session.knownFileIds = fileIds;
}

export function wmRebuildFlatPages(): void {
    // Only rebuild when the files changed shape, so re-entering the watermark
    // tab doesn't throw away the rendered-thumbnail cache.
    const next: WmPageEntry[] = [];
    for (const f of session.files) {
        for (let p = 1; p <= f.pageCount; p++) next.push({ fileId: f.id, pageNum: p });
    }
    const cur = session.wmFlatPages;
    if (cur.length === next.length && next.every((e, i) => e.fileId === cur[i].fileId && e.pageNum === cur[i].pageNum)) return;
    session.wmFlatPages = next;
    sessionHooks.flatPagesRebuilt();
}

/** Badge: `1` (single file) or `A1` (multi-file, letter = upload order). */
export function wmBadgeText(idx: number): string {
    const entry = session.wmFlatPages[idx];
    if (!entry) return "";
    if (session.files.length <= 1) return String(entry.pageNum);
    const fileIdx = session.files.findIndex(f => f.id === entry.fileId);
    return `${String.fromCharCode(65 + (fileIdx % 26))}${entry.pageNum}`;
}
