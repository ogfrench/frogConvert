/** What the PDF editor shows for each tool: the grid, its sidebar, and the toolbar and tray that replace the sidebar on a phone. */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { ChevronDownIcon, MoreVerticalIcon } from "../icons.tsx";
import { setScrollLock } from "../lib/scrollLock.ts";
import { Button } from "../ui/button.tsx";
import {
    Dropzone, FileCards, PageCards, WatermarkCards,
    type DropzoneActions, type FileCardActions, type PageCardActions, type WatermarkCardActions,
} from "./PdfGrids.tsx";
import {
    ActionButton, MergePanel, OrganizePanel, WatermarkPanel, WatermarkText, extractBtnText,
    type MergeActions, type OrganizeActions, type RangeDraft, type WatermarkActions,
} from "./PdfPanels.tsx";
import { session } from "./pdfSession.ts";
import { wmHasNoText } from "./watermarkPreview.ts";

export interface EditorView {
    trayOpen: boolean;
    range: RangeDraft | null;
    /** Set while cards are being dragged: those that travel hidden behind the dragged one. */
    away?: ReadonlySet<number>;
    /** Shows the sidebar's move buttons to someone working from the keyboard. */
    keyboardMode: boolean;
}

export interface EditorActions {
    dropzone: DropzoneActions;
    fileCards: FileCardActions;
    merge: MergeActions;
    pageCards: PageCardActions;
    organize: OrganizeActions;
    watermarkCards: WatermarkCardActions;
    watermark: WatermarkActions;
    openTray: (open: boolean) => void;
}

let lastEntered = "";

/** Cards slide in when a tool is opened, not when someone comes back to the one they left. */
function useEnterClass(view: string): string | false {
    const [entering] = useState(() => lastEntered !== view);
    useLayoutEffect(() => { lastEntered = view; }, [view]);
    return entering && "ws-content-enter";
}

const FOCUSABLE = 'button, [href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * The phone's bottom bar and the tray of options it opens. The tray stays in
 * the page while closed so it can slide, which is why it is not a Radix dialog:
 * one of those would hold focus from the moment it is rendered. It does not
 * trap focus, so it does not claim to be modal either.
 */
function PhoneControls({ className, bar, tray, open, onOpen }: {
    className?: string; bar: (more: ReactNode) => ReactNode; tray: ReactNode; open: boolean; onOpen: (open: boolean) => void;
}) {
    const sheet = useRef<HTMLDivElement>(null);
    const more = useRef<HTMLButtonElement>(null);
    const close = () => { onOpen(false); more.current?.focus(); };
    useLayoutEffect(() => {
        if (!open) return;
        setScrollLock("pdf-tray", true);
        (sheet.current!.querySelector<HTMLElement>(FOCUSABLE) ?? sheet.current!).focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            close();
        };
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("keydown", onKey);
            setScrollLock("pdf-tray", false);
        };
    }, [open]);

    const button = (
        <Button ref={more} variant="icon" className="ws-toolbar-icon" aria-label={open ? "Hide options" : "More options"} aria-expanded={open}
            onClick={() => open ? close() : onOpen(true)}>{open ? <ChevronDownIcon size={18} /> : <MoreVerticalIcon size={18} />}</Button>
    );
    return createPortal(
        <>
            <div className={clsx("ws-toolbar", className)}>{bar(button)}</div>
            <div className={clsx("ws-tray-overlay", open && "ws-tray-open")} onClick={close} />
            <div ref={sheet} className={clsx("ws-tray", open && "ws-tray-open")} role="dialog" aria-label="Options" tabIndex={-1}>
                <div className="ws-tray-scroll">{tray}</div>
            </div>
        </>, document.body);
}

interface ViewProps {
    actions: EditorActions;
    view: EditorView;
}

function MergeView({ actions, view }: ViewProps) {
    const enter = useEnterClass("merge-full");
    const panel = <MergePanel actions={actions.merge} />;
    return (
        <>
            <div className={clsx("card-base ws-grid-card", enter)}>
                <FileCards actions={actions.fileCards} dropzone={actions.dropzone} away={view.away} />
            </div>
            <div id="merge-sidebar" className={clsx("card-base ws-sidebar-card", enter)}>{panel}</div>
            <PhoneControls open={view.trayOpen} onOpen={actions.openTray} tray={panel} bar={more => (
                <>
                    <ActionButton off={session.files.length < 2} className="toolbar-primary ws-toolbar-action" onClick={actions.merge.merge}>Merge PDF</ActionButton>
                    {more}
                </>
            )} />
        </>
    );
}

function OrganizeView({ actions, view }: ViewProps) {
    const enter = useEnterClass("organize-full");
    return (
        <>
            <div className={clsx("card-base ws-grid-card", enter)}>
                <PageCards actions={actions.pageCards} dropzone={actions.dropzone} away={view.away} />
            </div>
            <div id="pdf-sidebar" className={clsx("card-base ws-sidebar-card", enter, view.keyboardMode && "ws-keyboard-mode")}>
                <OrganizePanel actions={actions.organize} range={view.range} />
            </div>
            <PhoneControls className="ws-toolbar--organize" open={view.trayOpen} onOpen={actions.openTray}
                tray={<OrganizePanel actions={actions.organize} range={view.range} tray />} bar={more => (
                    <>
                        <div className="ws-toolbar-row">
                            <Button variant="secondary" className="toolbar-primary ws-toolbar-extract" onClick={actions.organize.extract}>
                                {extractBtnText(session.selected.size)}
                            </Button>
                            {more}
                        </div>
                        <Button className="toolbar-primary ws-toolbar-export" onClick={actions.organize.save}>Export PDF</Button>
                    </>
                )} />
        </>
    );
}

function WatermarkView({ actions, view, problem }: ViewProps & { problem: string }) {
    const enter = useEnterClass("watermark-full");
    return (
        <>
            <div className={clsx("card-base ws-grid-card ws-wm-preview-card", enter)}>
                <WatermarkCards actions={actions.watermarkCards} dropzone={actions.dropzone} plain={wmHasNoText()} />
            </div>
            <div className={clsx("card-base ws-sidebar-card ws-wm-panel-card", enter)}>
                <WatermarkPanel actions={actions.watermark} range={view.range} problem={problem} />
            </div>
            <PhoneControls className="ws-toolbar--watermark" open={view.trayOpen} onOpen={actions.openTray}
                tray={<WatermarkPanel actions={actions.watermark} range={view.range} problem={problem} tray />} bar={more => (
                    <>
                        <div className="ws-prefix-input">
                            <span className="ws-prefix-input__label" aria-hidden="true">Watermark</span>
                            <WatermarkText className="ws-wm-text-input ws-prefix-input__field" actions={actions.watermark} />
                        </div>
                        <div className="ws-toolbar-row">
                            <ActionButton off={!!problem} className="toolbar-primary ws-toolbar-action ws-wm-download-btn"
                                onClick={actions.watermark.download}>Export PDF</ActionButton>
                            {more}
                        </div>
                    </>
                )} />
        </>
    );
}

function EmptyView({ dropzone }: { dropzone: DropzoneActions }) {
    const { activeTool } = session;
    const enter = useEnterClass(`${activeTool}-empty`);
    return (
        <div className={clsx("card-base ws-dropzone-card", enter)}>
            <Dropzone text={`Drop PDFs to ${activeTool}`} multi {...dropzone} />
        </div>
    );
}

export const editorIsEmpty = (): boolean =>
    session.activeTool === "organize" ? session.pages.length === 0 : session.files.length === 0;

/** `watermarkProblem` is why the watermarked PDF cannot be exported, or empty. */
export function PdfEditor({ actions, view, watermarkProblem }: ViewProps & { watermarkProblem: string }) {
    const { activeTool } = session;
    if (editorIsEmpty()) return <EmptyView key={activeTool} dropzone={actions.dropzone} />;
    if (activeTool === "merge") return <MergeView actions={actions} view={view} />;
    if (activeTool === "organize") return <OrganizeView actions={actions} view={view} />;
    return <WatermarkView actions={actions} view={view} problem={watermarkProblem} />;
}
