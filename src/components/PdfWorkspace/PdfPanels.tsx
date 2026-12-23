/**
 * The PDF editor's sidebars. Each panel renders into the desktop sidebar card
 * and into the phone tray; what it shows comes from `pdfSession`, what it does
 * comes in as actions.
 */
import { useId, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { clsx } from "clsx";
import type { SourceFile } from "../../tools/types.ts";
import { hexToRgb } from "../../tools/pdfWatermark.ts";
import { formatBytes, announce } from "../utils/index.ts";
import { ArrowDownIcon, ArrowUpIcon, XIcon } from "../icons.tsx";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import {
    session, selectedOrgIndices, setToRangeString, wmSelectedToRangeString, WM_DEFAULTS, type WmSettings,
} from "./pdfSession.ts";
import { wmTextHasInvalidChars } from "./watermarkPreview.ts";

const plural = (n: number, word: string) => `${n} ${word}${n !== 1 ? "s" : ""}`;
const fileLetter = (i: number) => String.fromCharCode(65 + (i % 26));
const fileMeta = (f: SourceFile) => `${plural(f.pageCount, "page")} · ${formatBytes(f.size)}`;

export const extractBtnText = (count: number): string =>
    count === 0 ? "Select pages to extract" : `Extract ${plural(count, "page")}`;

export interface FileActions {
    add: () => void;
    replaceAll: () => void;
    clear: () => void;
}

/** What someone is typing into a page range field, until the selection changes some other way. */
export interface RangeDraft {
    field: string;
    text: string;
    invalid: boolean;
}

// --- Shared pieces ---------------------------------------------------------

/** Looks and reads as off, but stays focusable so it can be found and explained. */
export function ActionButton({ off, className, ...props }: { off?: boolean } & ComponentProps<typeof Button>) {
    return <Button className={clsx(className, off && "disabled")} aria-disabled={off || undefined} {...props} />;
}

const SmallButton = ({ className, ...props }: ComponentProps<typeof Button>) =>
    <Button variant="plain" className={clsx("ws-btn ws-btn-small", className)} {...props} />;

/**
 * Removing a row takes its button with it, so say what happened and put focus
 * somewhere deliberate instead of letting it fall to <body>.
 */
function removeRow(button: HTMLElement, file: SourceFile, remove: () => void) {
    const list = button.closest<HTMLElement>(".ws-sidebar-files")!;
    const idx = [...list.querySelectorAll(".ws-file-list-remove")].indexOf(button);
    const hadFocus = document.activeElement === button;
    remove();
    const left = session.files.length;
    announce(left
        ? `Removed ${file.name}. ${left} ${left === 1 ? "file" : "files"} remaining.`
        : `Removed ${file.name}. No files left.`);
    if (!hadFocus) return;
    const remaining = list.isConnected ? list.querySelectorAll<HTMLElement>(".ws-file-list-remove") : [];
    // With the last file gone, the editor is back to its drop zone.
    if (remaining.length) remaining[Math.min(idx, remaining.length - 1)].focus();
    else document.querySelector<HTMLElement>(".ws-dropzone")?.focus();
}

/** Letters tell the files apart on the cards, so one file on its own has none. */
function FileList({ files, onRemove }: { files: SourceFile[]; onRemove: (file: SourceFile) => void }) {
    const multi = files.length > 1;
    return (
        <div className="ws-sidebar-files">
            {files.map((file, i) => (
                <div key={file.id} className="ws-sidebar-file">
                    <span className="ws-sidebar-filename" title={file.name}>{multi ? `${fileLetter(i)}: ` : ""}{file.name}</span>
                    {multi && <span className="ws-sidebar-meta">{fileMeta(file)}</span>}
                    <Button variant="icon" className="ws-hover-reveal ws-file-list-remove" aria-label={`Remove ${file.name}`}
                        onClick={(e: MouseEvent<HTMLButtonElement>) => removeRow(e.currentTarget, file, () => onRemove(file))}><XIcon /></Button>
                </div>
            ))}
        </div>
    );
}

function CountRow({ children, files }: { children: ReactNode; files: FileActions }) {
    return (
        <div className="ws-sidebar-count-row">
            <p className="ws-sidebar-count">{children}</p>
            {/* Both labels name their object for anyone hearing them out of context. */}
            <div className="ws-count-btn-group">
                <SmallButton aria-label="Replace all files" onClick={files.replaceAll}>Replace all</SmallButton>
                <SmallButton aria-label="Clear all files" onClick={files.clear}>Clear</SmallButton>
            </div>
        </div>
    );
}

function AddFileRow({ onAdd, onRestore }: { onAdd: () => void; onRestore?: () => void }) {
    return (
        <div className="ws-sidebar-btn-row">
            <SmallButton onClick={onAdd}>+ Add</SmallButton>
            {onRestore && <SmallButton onClick={onRestore}>Restore</SmallButton>}
        </div>
    );
}

const Divider = () => <hr className="ws-divider" />;
const SectionLabel = ({ children }: { children: string }) => <p className="ws-sidebar-section-label">{children}</p>;

function SelectButtons({ onAll, onNone }: { onAll: () => void; onNone: () => void }) {
    return (
        <div className="ws-sidebar-btn-row">
            <SmallButton onClick={onAll}>Select all</SmallButton>
            <SmallButton onClick={onNone}>Deselect all</SmallButton>
        </div>
    );
}

export interface RangeActions {
    typeRange: (field: string, text: string) => void;
    selectAll: () => void;
    deselectAll: () => void;
}

/** Shows the selection as page numbers, except to whoever is typing in it. */
function PageRange({ id, tray, range, value, className, placeholder, actions }: {
    id?: string; tray: boolean; range: RangeDraft | null; value: string; className: string; placeholder: string; actions: RangeActions;
}) {
    const field = tray ? "tray" : "sidebar";
    const draft = range?.field === field ? range : null;
    return (
        <>
            <SectionLabel>Pages</SectionLabel>
            <Input className={clsx("ws-range-input", className, draft?.invalid && "ws-input-error")} name="page-range" id={id}
                autoComplete="off" placeholder={placeholder} aria-label="Page range" aria-invalid={draft?.invalid || undefined}
                value={draft?.text ?? value} onInput={e => actions.typeRange(field, e.currentTarget.value)} />
            <SelectButtons onAll={actions.selectAll} onNone={actions.deselectAll} />
        </>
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
    const tooFew = files.length < 2;
    return (
        <>
            <CountRow files={actions}>{plural(files.length, "file")} · {plural(total, "page")}</CountRow>
            <FileList files={files} onRemove={actions.remove} />
            <AddFileRow onAdd={actions.add} />
            <div className="ws-sidebar-bottom">
                {selectedFiles.size > 0 && (
                    <Button variant="plain" className="ws-btn ws-action-btn ws-action-full" onClick={actions.removeSelected}>
                        Remove {plural(selectedFiles.size, "file")}
                    </Button>
                )}
                <ActionButton off={tooFew} className="ws-action-btn ws-action-full" onClick={actions.merge}>Merge PDF</ActionButton>
            </div>
        </>
    );
}

// --- Organize --------------------------------------------------------------

export interface OrganizeActions extends FileActions, RangeActions {
    remove: (file: SourceFile) => void;
    restore: () => void;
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
    const button = clsx("ws-btn ws-move-btn", !tray && "ws-btn-small");
    return (
        <div className={tray ? "ws-sidebar-btn-row" : "ws-sidebar-move-row"}>
            <ActionButton variant="plain" className={button} off={selected[0] === 0}
                aria-label={tray ? "Move selected pages up" : undefined} onClick={() => onMove("up")}><ArrowUpIcon /> Move up</ActionButton>
            <ActionButton variant="plain" className={button} off={selected[selected.length - 1] === session.pages.length - 1}
                aria-label={tray ? "Move selected pages down" : undefined} onClick={() => onMove("down")}>Move down <ArrowDownIcon /></ActionButton>
        </div>
    );
}

export function OrganizePanel({ actions, range, tray = false }: { actions: OrganizeActions; range: RangeDraft | null; tray?: boolean }) {
    const { files, pages, selected } = session;
    const modified = isPagesModified();
    const diff = pages.length - files.reduce((s, f) => s + f.pageCount, 0);
    const shownIds = [...new Set(pages.filter(p => p.type !== "blank").map(p => p.sourceFileId))];
    const shown = shownIds.flatMap(id => files.find(f => f.id === id) ?? []);
    const nothing = selected.size === 0;

    return (
        <>
            <CountRow files={actions}>
                {plural(files.length, "file")} · {plural(pages.length, "page")}
                {modified && <><sup>*</sup>{diff !== 0 && ` (${diff > 0 ? "+" : ""}${diff})`}</>}
            </CountRow>
            <FileList files={shown} onRemove={actions.remove} />
            {/* Restore rides with + Add; a third button in the count row wraps every label. */}
            <AddFileRow onAdd={actions.add} onRestore={modified ? actions.restore : undefined} />
            <Divider />
            <PageRange id={tray ? "ws-range-input-tray" : "ws-range-input-sidebar"} tray={tray} range={range} className="ws-org-range-input"
                placeholder={tray ? "e.g. 1-5, 8" : "e.g. 1-5, 8, 12-20"}
                value={setToRangeString(new Set(selectedOrgIndices()), pages.length)} actions={actions} />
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
                    <ActionButton variant="plain" off={nothing} className="ws-btn ws-action-btn ws-action-full" onClick={actions.extract}>
                        {extractBtnText(selected.size)}
                    </ActionButton>
                    <div className="ws-sidebar-export-row">
                        <Button className="ws-action-btn ws-action-full" onClick={actions.save}>Export PDF</Button>
                    </div>
                </div>
            )}
        </>
    );
}

// --- Watermark -------------------------------------------------------------

const WM_STYLE_KEYS = ["fontSize", "colorHex", "opacity", "rotation", "repeat"] as const;

/** Text is left out on purpose: it is the user's own words, not a style. */
const wmStyleIsDefault = () => WM_STYLE_KEYS.every(k => session.wmSettings[k] === WM_DEFAULTS[k]);

export interface WatermarkActions extends FileActions, RangeActions {
    remove: (file: SourceFile) => void;
    setText: (text: string) => void;
    setStyle: (change: Partial<WmSettings>) => void;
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

/** Slider plus editable number, two-way bound. */
function Slider({ label, name, min, max, value, unit, onChange }: {
    label: string; name: string; min: number; max: number; value: number; unit: string; onChange: (v: number) => void;
}) {
    const labelId = useId();
    /** What is in the number field while it is being typed, which may be out of range. */
    const [typed, setTyped] = useState<string | null>(null);
    const clamp = (v: number) => Math.max(min, Math.min(max, v));
    return (
        <div className="ws-wm-slider-row" data-wm={name}>
            <span className="ws-wm-row-label" id={labelId}>{label}</span>
            <input type="range" min={min} max={max} step={1} value={value} className="ws-wm-slider" aria-labelledby={labelId}
                onInput={e => onChange(Number(e.currentTarget.value))} />
            {/* aria-label, not labelledby: it distinguishes this from the slider beside it. */}
            <Input type="number" min={min} max={max} step={1} value={typed ?? value} className="ws-range-input ws-wm-num-input"
                aria-label={`${label} value`}
                onInput={e => {
                    setTyped(e.currentTarget.value);
                    onChange(clamp(Number(e.currentTarget.value)));
                }}
                onBlur={() => setTyped(null)} />
            <span className="ws-wm-slider-unit">{unit}</span>
        </div>
    );
}

function ColorRow({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
    const labelId = useId();
    const [typed, setTyped] = useState<string | null>(null);
    const invalid = typed !== null && !normalizeHex(typed);
    return (
        <div className="ws-wm-color-row" role="group" aria-labelledby={labelId}>
            <span className="ws-wm-row-label" id={labelId}>Color</span>
            <Input className={clsx("ws-range-input ws-wm-color-hex", invalid && "ws-input-error")} value={typed ?? value}
                maxLength={7} autoComplete="off" spellCheck={false} aria-label="Color hex" aria-invalid={invalid || undefined}
                onInput={e => {
                    setTyped(e.currentTarget.value);
                    const hex = normalizeHex(e.currentTarget.value);
                    if (hex) onChange(hex);
                }}
                onBlur={() => setTyped(null)} />
            <input type="color" className="ws-wm-color-swatch" value={value} aria-label="Color picker"
                onInput={e => onChange(e.currentTarget.value)} />
        </div>
    );
}

function StyleControls({ actions }: { actions: WatermarkActions }) {
    const { fontSize, colorHex, opacity, rotation, repeat } = session.wmSettings;
    const repeatBox = useRef<HTMLInputElement>(null);
    return (
        <>
            <Slider label="Size" name="size" min={8} max={256} value={fontSize} unit="pt" onChange={v => actions.setStyle({ fontSize: v })} />
            <ColorRow value={colorHex} onChange={hex => actions.setStyle({ colorHex: hex })} />
            <Slider label="Opacity" name="opacity" min={0} max={100} value={Math.round(opacity * 100)} unit="%"
                onChange={v => actions.setStyle({ opacity: v / 100 })} />
            <Slider label="Rotation" name="rotation" min={-90} max={90} value={rotation} unit="°" onChange={v => actions.setStyle({ rotation: v })} />
            {/* The visible span is the checkbox's label; an aria-label would shadow it. */}
            <label className="ws-wm-repeat-row">
                <input ref={repeatBox} type="checkbox" className="ws-wm-repeat-checkbox" checked={repeat}
                    onChange={e => actions.setStyle({ repeat: e.currentTarget.checked })} />
                <span>Repeat across page</span>
            </label>
            {/* Only shown off-default, so it also says that you are off-default. */}
            <div className="ws-sidebar-btn-row ws-wm-reset-row" hidden={wmStyleIsDefault()}>
                <SmallButton onClick={() => {
                    // The row is about to hide itself, which would strand focus.
                    repeatBox.current!.focus();
                    actions.resetStyle();
                }}>Reset style</SmallButton>
            </div>
        </>
    );
}

/** `<details>` drops its body the moment it closes, so the collapse plays first. */
function Customize({ children }: { children: ReactNode }) {
    const [state, setState] = useState<"closed" | "open" | "closing">("closed");
    return (
        <details className={clsx("ws-wm-style-details", state === "closing" && "ws-wm-closing")} open={state !== "closed"}
            // Find in page can open it too.
            onToggle={e => { if (e.currentTarget.open && state === "closed") setState("open"); }}>
            <summary className="ws-wm-style-summary" onClick={e => {
                e.preventDefault();
                if (state === "closed") setState("open");
                else if (state === "open") setState(matchMedia("(prefers-reduced-motion: reduce)").matches ? "closed" : "closing");
            }}>Customize</summary>
            <div className="ws-wm-style-body" style={state === "closing" ? { animation: "ws-wm-style-collapse 0.18s ease-in forwards" } : undefined}
                onAnimationEnd={e => { if (state === "closing" && e.target === e.currentTarget) setState("closed"); }}>{children}</div>
        </details>
    );
}

const BAD_CHARACTERS = "Some characters can't be rendered. Try basic Latin text.";

/** Whether the text holds characters the stamp's font cannot draw. */
const textIsBad = () => !!session.wmSettings.text.trim() && wmTextHasInvalidChars();

export function WatermarkText({ className, actions, ...props }: { className: string; actions: WatermarkActions } & ComponentProps<"input">) {
    const bad = textIsBad();
    return (
        <Input className={clsx(className, bad && "ws-input-error")} value={session.wmSettings.text} maxLength={200}
            placeholder="Watermark text" aria-label="Watermark text" aria-invalid={bad || undefined}
            onInput={e => actions.setText(e.currentTarget.value)} {...props} />
    );
}

/** `problem` is why the export is off, or empty. */
export function WatermarkPanel({ actions, range, problem, tray = false }: {
    actions: WatermarkActions; range: RangeDraft | null; problem: string; tray?: boolean;
}) {
    const { files } = session;
    const errorId = useId();
    const statusId = useId();
    const total = files.reduce((s, f) => s + f.pageCount, 0);
    return (
        <>
            <CountRow files={actions}>
                {files.length > 1 ? `${plural(files.length, "file")} · ${plural(total, "page")}` : plural(total, "page")}
            </CountRow>
            <FileList files={files} onRemove={actions.remove} />
            <AddFileRow onAdd={actions.add} />
            <Divider />
            {/* Scope before settings: files, then which pages, then what to stamp. */}
            <PageRange tray={tray} range={range} className="ws-wm-range-input" placeholder="e.g. 1-5, 8, 12-20"
                value={wmSelectedToRangeString()} actions={actions} />
            <Divider />
            <SectionLabel>Watermark</SectionLabel>
            {/* The phone's fixed toolbar already has the text field, so the tray skips it. */}
            {tray ? <div className="ws-wm-style-body"><StyleControls actions={actions} /></div> : (
                <>
                    <div className="ws-wm-text-row">
                        <WatermarkText className="ws-range-input ws-wm-text-input" actions={actions} aria-describedby={errorId} />
                    </div>
                    <p className="ws-wm-text-error ws-wm-error-msg" id={errorId}>{textIsBad() && BAD_CHARACTERS}</p>
                    <Customize><StyleControls actions={actions} /></Customize>
                </>
            )}
            <div className="ws-sidebar-bottom ws-wm-actions">
                <ActionButton off={!!problem} className="ws-action-btn ws-action-full ws-wm-download-btn" aria-describedby={statusId}
                    onClick={actions.download}>Export PDF</ActionButton>
                <p className="ws-wm-status ws-wm-error-msg" id={statusId} aria-live="polite">{problem}</p>
            </div>
        </>
    );
}
