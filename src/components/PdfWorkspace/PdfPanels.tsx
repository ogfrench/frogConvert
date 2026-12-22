/**
 * The PDF editor's sidebars. Each panel renders into the desktop sidebar card
 * and into the phone tray; what it shows comes from `pdfSession`, what it does
 * comes in as actions. Inputs are uncontrolled: the workspace writes into them,
 * so a repaint never takes the caret or a half-typed value away.
 */
import type { FormEvent, MouseEvent } from "react";
import type { SourceFile } from "../../tools/types.ts";
import { hexToRgb } from "../../tools/pdfWatermark.ts";
import { formatBytes, announce } from "../utils/index.ts";
import { Icons } from "../icons.ts";
import {
    session, selectedOrgIndices, setToRangeString, wmSelectedToRangeString, WM_DEFAULTS,
} from "./pdfSession.ts";

const plural = (n: number, word: string) => `${n} ${word}${n !== 1 ? "s" : ""}`;
const fileLetter = (i: number) => String.fromCharCode(65 + (i % 26));
const fileMeta = (f: SourceFile) => `${plural(f.pageCount, "page")} · ${formatBytes(f.size)}`;
/** Trusted, static icon markup, so the icon sits directly inside its button. */
const html = (markup: string) => ({ __html: markup });
const disabled = (off: boolean) => (off ? { "aria-disabled": true } : {});
const off = (isOff: boolean) => (isOff ? " disabled" : "");

export const extractBtnText = (count: number): string =>
    count === 0 ? "Select pages to extract" : `Extract ${plural(count, "page")}`;

export interface FileActions {
    add: () => void;
    replaceAll: () => void;
    clear: () => void;
}

// --- Shared pieces ---------------------------------------------------------

/**
 * Removing a row takes its button with it, so say what happened and put focus
 * somewhere deliberate instead of letting it fall to <body>.
 */
function removeRow(button: HTMLElement, file: SourceFile, remove: () => void) {
    const panel = button.closest<HTMLElement>(".ws-tray-scroll, .ws-sidebar-card, .ws-wm-panel-card");
    const idx = panel ? [...panel.querySelectorAll(".ws-file-list-remove")].indexOf(button) : -1;
    const hadFocus = document.activeElement === button;
    remove();
    const left = session.files.length;
    announce(left
        ? `Removed ${file.name}. ${left} ${left === 1 ? "file" : "files"} remaining.`
        : `Removed ${file.name}. No files left.`);
    if (!hadFocus) return;
    if (panel?.isConnected) {
        // The panel outlived the row: the neighbouring ×, or the button row
        // if that was the last file.
        const remaining = panel.querySelectorAll<HTMLElement>(".ws-file-list-remove");
        if (remaining.length) remaining[Math.min(idx, remaining.length - 1)].focus();
        else panel.querySelector<HTMLElement>(".ws-sidebar-btn-row button")?.focus();
        return;
    }
    // The panel was rebuilt. A reopened tray has already claimed focus.
    const tray = document.querySelector(".ws-tray.ws-tray-open");
    if (tray?.contains(document.activeElement)) return;
    document.querySelector<HTMLElement>(".ws-dropzone")?.focus();
}

function FileList({ rows, onRemove }: {
    rows: { file: SourceFile; letter?: string; meta?: string }[];
    onRemove: (file: SourceFile) => void;
}) {
    return (
        <div className="ws-sidebar-files">
            {rows.map(({ file, letter, meta }) => (
                <div key={file.id} className="ws-sidebar-file">
                    <span className="ws-sidebar-filename" title={file.name}>{letter ? `${letter}: ` : ""}{file.name}</span>
                    {meta !== undefined && <span className="ws-sidebar-meta">{meta}</span>}
                    <button className="icon-btn ws-hover-reveal ws-file-list-remove" aria-label={`Remove ${file.name}`}
                        dangerouslySetInnerHTML={html(Icons.x())}
                        onClick={(e: MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            removeRow(e.currentTarget, file, () => onRemove(file));
                        }} />
                </div>
            ))}
        </div>
    );
}

function CountRow({ children, files }: { children: React.ReactNode; files: FileActions }) {
    return (
        <div className="ws-sidebar-count-row">
            <p className="ws-sidebar-count">{children}</p>
            {/* Both labels name their object for anyone hearing them out of context. */}
            <div className="ws-count-btn-group">
                <button className="ws-btn ws-btn-small" aria-label="Replace all files" onClick={files.replaceAll}>Replace all</button>
                <button className="ws-btn ws-btn-small" aria-label="Clear all files" onClick={files.clear}>Clear</button>
            </div>
        </div>
    );
}

function AddFileRow({ onAdd, onRestore }: { onAdd: () => void; onRestore?: () => void }) {
    return (
        <div className="ws-sidebar-btn-row">
            <button className="ws-btn ws-btn-small" onClick={onAdd}>+ Add</button>
            {onRestore && <button className="ws-btn ws-btn-small" onClick={onRestore}>Restore</button>}
        </div>
    );
}

const Divider = () => <hr className="ws-divider" />;
const SectionLabel = ({ children }: { children: string }) => <p className="ws-sidebar-section-label">{children}</p>;

function SelectButtons({ onAll, onNone }: { onAll: () => void; onNone: () => void }) {
    return (
        <div className="ws-sidebar-btn-row">
            <button className="ws-btn ws-btn-small" onClick={onAll}>Select all</button>
            <button className="ws-btn ws-btn-small" onClick={onNone}>Deselect all</button>
        </div>
    );
}

// --- Merge -----------------------------------------------------------------

export interface MergeActions extends FileActions {
    remove: (file: SourceFile) => void;
    removeSelected: () => void;
    merge: () => void;
}

export function MergePanel({ actions }: { actions: MergeActions }) {
    const { files, selectedFiles } = session;
    const total = files.reduce((s, f) => s + f.pageCount, 0);
    const multi = files.length > 1;
    const tooFew = files.length < 2;
    return (
        <>
            <CountRow files={actions}>{plural(files.length, "file")} · {plural(total, "page")}</CountRow>
            <FileList onRemove={actions.remove}
                rows={files.map((file, i) => ({ file, letter: multi ? fileLetter(i) : undefined, meta: multi ? fileMeta(file) : undefined }))} />
            <AddFileRow onAdd={actions.add} />
            <div className="ws-sidebar-bottom">
                {selectedFiles.size > 0 && (
                    <button className="ws-btn ws-action-btn ws-action-full" onClick={actions.removeSelected}>
                        Remove {plural(selectedFiles.size, "file")}
                    </button>
                )}
                <button className={`btn-primary ws-action-btn ws-action-full${off(tooFew)}`} {...disabled(tooFew)} onClick={actions.merge}>
                    Merge PDF
                </button>
            </div>
        </>
    );
}

// --- Organize --------------------------------------------------------------

export interface OrganizeActions extends FileActions {
    remove: (file: SourceFile) => void;
    restore: () => void;
    rangeInput: (input: HTMLInputElement) => void;
    selectAll: () => void;
    deselectAll: () => void;
    move: (dir: "up" | "down", tray: boolean) => void;
    extract: () => void;
    save: () => void;
}

/** True once the pages differ from what the files alone would give. */
function isPagesModified(): boolean {
    let idx = 0;
    for (const sf of session.files) {
        for (let p = 1; p <= sf.pageCount; p++) {
            const pg = session.pages[idx++];
            if (!pg || pg.type !== "source" || pg.sourceFileId !== sf.id || pg.sourcePageNum !== p || pg.rotation !== 0) return true;
        }
    }
    return idx !== session.pages.length; // extra pages (blanks)
}

function MoveButtons({ tray, onMove }: { tray: boolean; onMove: (dir: "up" | "down") => void }) {
    const selected = selectedOrgIndices();
    const atTop = selected[0] === 0;
    const atBottom = selected[selected.length - 1] === session.pages.length - 1;
    const size = tray ? "" : " ws-btn-small";
    return (
        <div className={tray ? "ws-sidebar-btn-row" : "ws-sidebar-move-row"}>
            <button className={`ws-btn${size} ws-move-btn${off(atTop)}`} data-dir="up" {...disabled(atTop)}
                aria-label={tray ? "Move selected pages up" : undefined}
                onClick={() => onMove("up")} dangerouslySetInnerHTML={html(`${Icons.arrowUp()} Move up`)} />
            <button className={`ws-btn${size} ws-move-btn${off(atBottom)}`} data-dir="down" {...disabled(atBottom)}
                aria-label={tray ? "Move selected pages down" : undefined}
                onClick={() => onMove("down")} dangerouslySetInnerHTML={html(`Move down ${Icons.arrowDown()}`)} />
        </div>
    );
}

export function OrganizePanel({ actions, tray = false }: { actions: OrganizeActions; tray?: boolean }) {
    const { files, pages, selected } = session;
    const modified = isPagesModified();
    const diff = pages.length - files.reduce((s, f) => s + f.pageCount, 0);
    const shownIds = [...new Set(pages.filter(p => p.type !== "blank").map(p => p.sourceFileId))];
    const shown = shownIds.flatMap(id => files.find(f => f.id === id) ?? []);
    const multi = shown.length > 1;
    const nothing = selected.size === 0;

    return (
        <>
            <CountRow files={actions}>
                {plural(files.length, "file")} · {plural(pages.length, "page")}
                {modified && <><sup>*</sup>{diff !== 0 && ` (${diff > 0 ? "+" : ""}${diff})`}</>}
            </CountRow>
            <FileList onRemove={actions.remove}
                rows={shown.map((file, i) => ({ file, letter: multi ? fileLetter(i) : undefined, meta: multi ? fileMeta(file) : undefined }))} />
            {/* Restore rides with + Add; a third button in the count row wraps every label. */}
            <AddFileRow onAdd={actions.add} onRestore={modified ? actions.restore : undefined} />
            <Divider />
            <SectionLabel>Pages</SectionLabel>
            <input type="text" className="ws-range-input ws-org-range-input" name="page-range"
                id={tray ? "ws-range-input-tray" : "ws-range-input-sidebar"} autoComplete="off"
                placeholder={tray ? "e.g. 1-5, 8" : "e.g. 1-5, 8, 12-20"} aria-label="Page range"
                defaultValue={setToRangeString(new Set(selectedOrgIndices()), pages.length)}
                onInput={(e: FormEvent<HTMLInputElement>) => actions.rangeInput(e.currentTarget)} />
            <SelectButtons onAll={actions.selectAll} onNone={actions.deselectAll} />
            {tray ? (
                /* Touch fallback for drag reorder, which needs a long press. */
                !nothing && (
                    <>
                        <Divider />
                        <SectionLabel>Reorder</SectionLabel>
                        <MoveButtons tray onMove={dir => actions.move(dir, true)} />
                    </>
                )
            ) : (
                <div className="ws-sidebar-bottom">
                    {!nothing && <MoveButtons tray={false} onMove={dir => actions.move(dir, false)} />}
                    <button className={`ws-btn ws-action-btn ws-action-full${off(nothing)}`} {...disabled(nothing)} onClick={actions.extract}>
                        {extractBtnText(selected.size)}
                    </button>
                    <div className="ws-sidebar-export-row">
                        <button className="btn-primary ws-action-btn ws-action-full" onClick={actions.save}>Export PDF</button>
                    </div>
                </div>
            )}
        </>
    );
}

// --- Watermark -------------------------------------------------------------

const WM_STYLE_KEYS = ["fontSize", "colorHex", "opacity", "rotation", "repeat"] as const;

/** Text is left out on purpose: it is the user's own words, not a style. */
export const wmStyleIsDefault = () => WM_STYLE_KEYS.every(k => session.wmSettings[k] === WM_DEFAULTS[k]);

export interface WatermarkActions extends FileActions {
    remove: (file: SourceFile) => void;
    rangeInput: (input: HTMLInputElement) => void;
    selectAll: () => void;
    deselectAll: () => void;
    textInput: (input: HTMLInputElement) => void;
    styleChanged: () => void;
    resetStyle: () => void;
    download: () => void;
}

/** Accepts `#fff` and bare hex like the engine does; the swatch needs `#rrggbb`. */
function normalizeHex(raw: string): string | null {
    let s = raw.trim();
    if (s && !s.startsWith("#")) s = "#" + s;
    try { hexToRgb(s); } catch { return null; }
    if (s.length === 4) s = "#" + [...s.slice(1)].map(c => c + c).join("");
    return s.toLowerCase();
}

const markInvalid = (input: HTMLInputElement, invalid: boolean) => {
    input.classList.toggle("ws-input-error", invalid);
    if (invalid) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
};

/** Slider plus editable number, two-way bound. `name` is what wmSyncStyleInputs finds. */
function Slider({ label, name, min, max, value, unit, labelId, onChange }: {
    label: string; name: string; min: number; max: number; value: number; unit: string; labelId: string;
    onChange: (v: number) => void;
}) {
    const clamp = (v: number) => Math.max(min, Math.min(max, v));
    const sibling = (input: HTMLInputElement, selector: string) => input.parentElement!.querySelector<HTMLInputElement>(selector)!;
    return (
        <div className="ws-wm-slider-row" data-wm={name}>
            <span className="ws-wm-row-label" id={labelId}>{label}</span>
            <input type="range" min={min} max={max} step={1} defaultValue={value} className="ws-wm-slider" aria-labelledby={labelId}
                onInput={e => {
                    const v = Number(e.currentTarget.value);
                    sibling(e.currentTarget, ".ws-wm-num-input").value = String(v);
                    onChange(v);
                }} />
            {/* aria-label, not labelledby: it distinguishes this from the slider beside it. */}
            <input type="number" min={min} max={max} step={1} defaultValue={value} className="ws-range-input ws-wm-num-input"
                aria-label={`${label} value`}
                onInput={e => {
                    const raw = Number(e.currentTarget.value);
                    if (!Number.isFinite(raw)) return;
                    sibling(e.currentTarget, ".ws-wm-slider").value = String(clamp(raw));
                    onChange(clamp(raw));
                }}
                onBlur={e => {
                    const raw = Number(e.currentTarget.value);
                    if (!Number.isFinite(raw)) { e.currentTarget.value = String(value); return; }
                    e.currentTarget.value = String(clamp(raw));
                    sibling(e.currentTarget, ".ws-wm-slider").value = String(clamp(raw));
                    onChange(clamp(raw));
                }} />
            <span className="ws-wm-slider-unit">{unit}</span>
        </div>
    );
}

function ColorRow({ labelId, onChange }: { labelId: string; onChange: (hex: string) => void }) {
    const swatchOf = (input: HTMLInputElement) => input.parentElement!.querySelector<HTMLInputElement>(".ws-wm-color-swatch")!;
    return (
        <div className="ws-wm-color-row" role="group" aria-labelledby={labelId}>
            <span className="ws-wm-row-label" id={labelId}>Color</span>
            <input type="text" className="ws-range-input ws-wm-color-hex" defaultValue={session.wmSettings.colorHex}
                maxLength={7} autoComplete="off" spellCheck={false} aria-label="Color hex"
                onInput={e => {
                    const hex = normalizeHex(e.currentTarget.value);
                    markInvalid(e.currentTarget, !hex);
                    if (!hex) return;
                    swatchOf(e.currentTarget).value = hex;
                    onChange(hex);
                }}
                onBlur={e => {
                    if (!normalizeHex(e.currentTarget.value)) e.currentTarget.value = swatchOf(e.currentTarget).value;
                    markInvalid(e.currentTarget, false);
                }} />
            <input type="color" className="ws-wm-color-swatch" defaultValue={session.wmSettings.colorHex} aria-label="Color picker"
                onInput={e => {
                    const hex = e.currentTarget.parentElement!.querySelector<HTMLInputElement>(".ws-wm-color-hex")!;
                    hex.value = e.currentTarget.value;
                    markInvalid(hex, false);
                    onChange(e.currentTarget.value);
                }} />
        </div>
    );
}

/** `<details>` drops its body the moment it closes, so play the collapse first. */
function closeWithAnimation(e: MouseEvent<HTMLElement>) {
    const details = e.currentTarget.parentElement as HTMLDetailsElement;
    if (!details.open || details.classList.contains("ws-wm-closing")) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    e.preventDefault();
    const body = details.querySelector<HTMLElement>(".ws-wm-style-body")!;
    details.classList.add("ws-wm-closing");
    body.style.animation = "ws-wm-style-collapse 0.18s ease-in forwards";
    body.addEventListener("animationend", () => {
        body.style.animation = "";
        details.classList.remove("ws-wm-closing");
        details.open = false;
    }, { once: true });
}

export function WatermarkPanel({ actions, tray = false, seq }: { actions: WatermarkActions; tray?: boolean; seq: number }) {
    const { files, wmSettings } = session;
    if (files.length === 0) return null;
    const multi = files.length > 1;
    const total = files.reduce((s, f) => s + f.pageCount, 0);
    const textErrId = `wm-text-err-${seq}`;
    const statusId = `wm-status-${seq}`;
    const set = <K extends keyof typeof wmSettings>(key: K, value: (typeof wmSettings)[K]) => {
        session.wmSettings[key] = value;
        actions.styleChanged();
    };

    const styleBody = (
        <div className="ws-wm-style-body">
            <Slider label="Size" name="size" min={8} max={256} value={wmSettings.fontSize} unit="pt"
                labelId={`wm-lbl-size-${seq}`} onChange={v => set("fontSize", v)} />
            <ColorRow labelId={`wm-lbl-color-${seq}`} onChange={hex => set("colorHex", hex)} />
            <Slider label="Opacity" name="opacity" min={0} max={100} value={Math.round(wmSettings.opacity * 100)} unit="%"
                labelId={`wm-lbl-opacity-${seq}`} onChange={v => set("opacity", Math.max(0, Math.min(1, v / 100)))} />
            <Slider label="Rotation" name="rotation" min={-90} max={90} value={wmSettings.rotation} unit="°"
                labelId={`wm-lbl-rotation-${seq}`} onChange={v => set("rotation", v)} />
            {/* The visible span is the checkbox's label; an aria-label would shadow it. */}
            <label className="ws-wm-repeat-row">
                <input type="checkbox" className="ws-wm-repeat-checkbox" defaultChecked={wmSettings.repeat}
                    onChange={e => {
                        const checked = e.currentTarget.checked;
                        document.querySelectorAll<HTMLInputElement>(".ws-wm-repeat-checkbox").forEach(c => { c.checked = checked; });
                        set("repeat", checked);
                    }} />
                <span>Repeat across page</span>
            </label>
            {/* Only shown off-default, so it also says that you are off-default. */}
            <div className="ws-sidebar-btn-row ws-wm-reset-row" hidden={wmStyleIsDefault()}>
                <button className="ws-btn ws-btn-small" onClick={e => {
                    // The row is about to hide itself, which would strand focus.
                    e.currentTarget.closest(".ws-wm-style-body")!.querySelector<HTMLInputElement>(".ws-wm-repeat-checkbox")!.focus();
                    actions.resetStyle();
                }}>Reset style</button>
            </div>
        </div>
    );

    return (
        <>
            <CountRow files={actions}>
                {multi ? `${plural(files.length, "file")} · ${plural(total, "page")}` : plural(total, "page")}
            </CountRow>
            <FileList onRemove={actions.remove}
                rows={files.map((file, i) => ({ file, letter: multi ? fileLetter(i) : undefined, meta: multi ? fileMeta(file) : undefined }))} />
            <AddFileRow onAdd={actions.add} />
            <Divider />
            {/* Scope before settings: files, then which pages, then what to stamp. */}
            <SectionLabel>Pages</SectionLabel>
            <input type="text" className="ws-range-input ws-wm-range-input" placeholder="e.g. 1-5, 8, 12-20"
                defaultValue={wmSelectedToRangeString()} autoComplete="off" aria-label="Page range"
                onInput={e => actions.rangeInput(e.currentTarget)} />
            <SelectButtons onAll={actions.selectAll} onNone={actions.deselectAll} />
            <Divider />
            <SectionLabel>Watermark</SectionLabel>
            {/* The phone's fixed toolbar already has the text field, so the tray skips it. */}
            {!tray && (
                <>
                    <div className="ws-wm-text-row">
                        <input type="text" className="ws-range-input ws-wm-text-input" defaultValue={wmSettings.text} maxLength={200}
                            placeholder="Watermark text" aria-label="Watermark text" aria-describedby={textErrId}
                            onInput={e => actions.textInput(e.currentTarget)} />
                    </div>
                    <p className="ws-wm-text-error ws-wm-error-msg" id={textErrId} />
                </>
            )}
            {tray ? styleBody : (
                <details className="ws-wm-style-details">
                    <summary className="ws-wm-style-summary" onClick={closeWithAnimation}>Customize</summary>
                    {styleBody}
                </details>
            )}
            <div className="ws-sidebar-bottom ws-wm-actions">
                <button className="btn-primary ws-action-btn ws-action-full ws-wm-download-btn" aria-describedby={statusId}
                    onClick={actions.download}>Export PDF</button>
                <p className="ws-wm-status ws-wm-error-msg" id={statusId} aria-live="polite" />
            </div>
        </>
    );
}
