import "./Popup.css";
import { useLayoutEffect, useRef, type ComponentType, type ReactElement, type ReactNode } from "react";
import { clsx } from "clsx";
import { closeDialog, isDialogOpen, openDialog } from "../Dialog/dialogs.tsx";
import { allOptionsRef, isFileSupported } from "../store/store.ts";
import { formatBytes } from "../utils/index.ts";
import { AlertView, ChoiceView, TypeFilterView, UploadSummaryView, UnsupportedView, type TypeChoice } from "./PopupViews.tsx";

const ID = "popup";
const MORPH_MS = 280;

interface PopupOptions {
  /** A tap outside or Escape does not close it. */
  persistent?: boolean;
  /** Runs instead of closing, even when persistent. */
  onEscape?: () => void;
  /** This content left the screen: the popup closed, or shows something else now. */
  onGone?: () => void;
}

let shown: { content: ReactElement; onGone?: () => void } | null = null;
let version = 0;
let morph: Animation | undefined;

function leaveContent() {
  const left = shown;
  shown = null;
  left?.onGone?.();
}

/** Show `content` in the app's one popup, replacing whatever is in it. */
export function showPopup(content: ReactElement, { persistent, onEscape, onGone }: PopupOptions = {}) {
  const from = isDialogOpen(ID) ? document.getElementById(ID)?.getBoundingClientRect().height ?? null : null;
  leaveContent();
  shown = { content, onGone };
  openDialog(ID, {
    view: <PopupBody version={++version} from={from}>{content}</PopupBody>,
    className: "popup-size", live: true, persistent, onEscape, onClose: leaveContent,
  });
}

export function hidePopup() {
  closeDialog(ID);
}

/** Whether the popup is open and showing this component. */
export const popupShows = (view: ComponentType<any>): boolean => shown?.content.type === view;

/**
 * Keyed by version, so new content always mounts afresh and the old content's
 * effects end. When it replaces other content the box eases from its old
 * height, `from`, to the new one while the content fades in; it used to jump
 * from 394px to 564px in one frame.
 */
function PopupBody({ version, from, children }: { version: number; from: number | null; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    morph?.cancel();
    const box = body.current?.closest<HTMLElement>(".modal-container");
    if (from === null || !box?.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const to = box.getBoundingClientRect().height;
    if (Math.abs(to - from) < 2) return;
    morph = box.animate([{ height: `${from}px` }, { height: `${to}px` }],
      { duration: MORPH_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }, [version, from]);
  return <div key={version} ref={body} className={clsx("popup-scroll", from !== null && "popup-content-in")}>{children}</div>;
}

// --- Ready-made popups ---

/**
 * Show a simple alert popup with a title, message, and dismiss button.
 */
export function showAlertPopup(
  title: string,
  message: ReactNode,
  buttonText: string = "Got it",
): void {
  showPopup(<AlertView title={title} message={message} buttonText={buttonText} onDone={hidePopup} />);
}

/**
 * Show a two-button confirm popup. Title + plain-text body + primary/secondary
 * buttons. Each button click hides the popup, then runs its callback if any.
 */
export function showConfirmPopup(
  title: string,
  body: string,
  primary: { label: string; onClick?: () => void | Promise<void> },
  secondary: { label: string; onClick?: () => void | Promise<void> },
): void {
  const closeThen = (run?: () => void | Promise<void>) => async () => {
    hidePopup();
    await run?.();
  };
  showPopup(<ChoiceView title={title} body={body} actions={[
    { label: primary.label, primary: true, onClick: closeThen(primary.onClick) },
    { label: secondary.label, onClick: closeThen(secondary.onClick) },
  ]} />);
}

export function showSizeWarningPopup(
  totalSize: number,
  fileCount: number,
  onProceed: () => void,
): void {
  const sizeStr = `~${formatBytes(totalSize)}`;
  const title = fileCount > 1 ? "Large files detected" : "Large file detected";
  const body = fileCount > 1
    ? `These files are ${sizeStr} total. Browsers can struggle with large files and may slow down or crash.`
    : `This file is ${sizeStr}. Browsers can struggle with large files and may slow down or crash.`;

  showPopup(<ChoiceView title={title} body={body} actions={[
    { label: "Go back", onClick: hidePopup },
    { label: "Convert anyway", primary: true, onClick: () => { hidePopup(); onProceed(); } },
  ]} />);
}

export function showFileTypeMismatchPopup(files: File[], onProceed: (filtered: File[]) => void) {
  const typeGroups = new Map<string, File[]>();
  for (const file of files) {
    const type = file.type || "unknown";
    if (!typeGroups.has(type)) typeGroups.set(type, []);
    typeGroups.get(type)!.push(file);
  }

  const opts = allOptionsRef.value;
  const choices: TypeChoice[] = [...typeGroups.entries()].map(([type, group]) => {
    const ext = group[0].name.split(".").pop()?.toUpperCase() || "Unknown";
    const hint = LEGACY_OFFICE_HINT[ext.toLowerCase()];
    return {
      type, ext, count: group.length,
      supported: opts.length === 0 || isFileSupported(group[0], opts),
      tag: hint ? `Save as .${hint.modern}` : "Not supported",
    };
  });
  choices.sort((a, b) => Number(b.supported) - Number(a.supported));

  showPopup(<TypeFilterView choices={choices} onBack={hidePopup} onKeep={type => {
    hidePopup();
    onProceed(files.filter(f => (f.type || "unknown") === type));
  }} />);
}

// --- Upload summary (read-only list of which files were added / skipped) ---

type UploadSkipReason = "unsupported" | "too-large" | "page-limit" | "file-limit" | "load-error";

export type UploadResult =
  | { name: string; status: "added" }
  | { name: string; status: "skipped"; reason: UploadSkipReason };

const SKIP_LABEL: Record<UploadSkipReason, string> = {
  "unsupported": "Not supported",
  "too-large":   "Too large",
  "page-limit":  "Page limit",
  "file-limit":  "File limit",
  "load-error":  "Couldn't read PDF",
};

export interface UploadLimits {
  pages?: number;
  sizeBytes?: number;
  files?: number;
}

export function showUploadSummaryPopup(results: UploadResult[], limits?: UploadLimits): void {
  let added = 0;
  const reasons = new Set<UploadSkipReason>();
  for (const r of results) {
    if (r.status === "added") added++;
    else reasons.add(r.reason);
  }
  const skipped = results.length - added;

  const title = added === 0
    ? "Couldn't add all files"
    : skipped === 0
      ? `Added ${added} file${added !== 1 ? "s" : ""}`
      : `Added ${added} of ${results.length} files`;

  const parts: string[] = [];
  if (reasons.has("file-limit") && limits?.files != null) parts.push(`${limits.files} files`);
  if (reasons.has("page-limit") && limits?.pages != null) parts.push(`${limits.pages} pages`);
  if (reasons.has("too-large")  && limits?.sizeBytes != null) parts.push(formatBytes(limits.sizeBytes));
  const limit = !parts.length ? null
    : parts.length === 1 ? `Limit: ${parts[0]} total.` : `Limits: ${parts.join(" · ")} total.`;

  showPopup(<UploadSummaryView title={title} limit={limit} onDone={hidePopup}
    rows={results.map(r => ({ name: r.name, status: r.status, tag: r.status === "added" ? "Added" : SKIP_LABEL[r.reason] }))} />);
}

export const LEGACY_OFFICE_HINT: Record<string, { app: string; modern: string }> = {
  doc:  { app: "Word",       modern: "DOCX" },
  docm: { app: "Word",       modern: "DOCX" },
  xls:  { app: "Excel",      modern: "XLSX" },
  xlsm: { app: "Excel",      modern: "XLSX" },
  xlsb: { app: "Excel",      modern: "XLSX" },
  ppt:  { app: "PowerPoint", modern: "PPTX" },
  pptm: { app: "PowerPoint", modern: "PPTX" },
};

export function showUnsupportedFilePopup(files: File[]) {
  const ext = files[0].name.split(".").pop()?.toUpperCase() || "this";
  showPopup(<UnsupportedView many={files.length > 1} ext={ext} hint={LEGACY_OFFICE_HINT[ext.toLowerCase()]} onDone={hidePopup} />);
}
