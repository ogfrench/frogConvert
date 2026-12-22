import "./Popup.css";
import { createElement, isValidElement, type ReactElement } from "react";
import { ui, allOptionsRef, isFileSupported } from "../store/store.ts";
import { formatBytes } from "../utils/index.ts";

import { ModalManager } from "../utils/ModalManager.ts";
import { paint } from "../lib/paint.ts";
import { guardRepeat } from "./guardRepeat.ts";
import { AlertView, ChoiceView, TypeFilterView, UploadSummaryView, UnsupportedView, type TypeChoice } from "./PopupViews.tsx";

// --- Popup ---

/** Content lives inside `.popup-scroll`, not directly on #popup. The outer
 *  #popup clips with border-radius + overflow:hidden; popups that need
 *  scrolling supply their own inner scroller (.type-filter-scroll,
 *  .upload-summary-list).
 *
 *  Also strips any non-scroll direct children that earlier code appended as a
 *  sibling (e.g. ensureCancelButton's `.popup-actions-footer` from a progress
 *  popup). Pre-refactor, popup rotation did `popupBox.innerHTML = ""` and
 *  wiped those automatically; this preserves that semantic so a stale cancel
 *  button can't bleed into the next popup. */
function popupContent(): HTMLDivElement {
  let scroll = ui.popupBox.querySelector<HTMLDivElement>(":scope > .popup-scroll");
  for (const child of Array.from(ui.popupBox.children)) {
    if (child !== scroll) child.remove();
  }
  if (!scroll) {
    scroll = document.createElement("div");
    scroll.className = "popup-scroll";
    ui.popupBox.appendChild(scroll);
  }
  return scroll;
}

/** React content gets a scroll element of its own, so nothing else writes into its root. */
function paintContent(content: ReactElement): void {
  const scroll = document.createElement("div");
  scroll.className = "popup-scroll";
  ui.popupBox.replaceChildren(scroll);
  paint(scroll, content);
}

function fillContent(content: string | Node | Node[] | ReactElement): void {
  if (isValidElement(content)) return paintContent(content);
  const scroll = popupContent();
  if (typeof content === "string") {
    scroll.innerHTML = content;
    return;
  }
  scroll.innerHTML = "";
  for (const node of Array.isArray(content) ? content : [content as Node]) scroll.appendChild(node);
}

/**
 * SECURITY: When content is a string it is injected via innerHTML.
 * Only pass hardcoded HTML strings, never pass user-supplied content.
 */
export function showPopup(content: string | Node | Node[] | ReactElement, persistent = false, onEscape?: () => void) {
  morphPopup(() => fillContent(content));
  ModalManager.open(ui.popupBox, ui.popupBackground, hidePopup, persistent, onEscape);
}

export function hidePopup() {
  ModalManager.close(ui.popupBox, ui.popupBackground);
}

export function replacePopup(content: Node[] | ReactElement, persistent = false, onEscape?: () => void) {
  morphPopup(() => fillContent(content));
  ModalManager.replaceTop(ui.popupBox, ui.popupBackground, hidePopup, persistent, onEscape);
}

const MORPH_MS = 280;
let endMorph: (() => void) | null = null;

/**
 * Swap what an open popup shows without the box jumping. Progress to result
 * went from 394px to 564px in one frame: the box now eases from its old height
 * to its new one (it is centred with a transform, so it grows evenly up and
 * down) while the new content fades in. A closed popup, or a reduced-motion
 * user, gets the swap as before.
 */
function morphPopup(apply: () => void) {
  const box = ui.popupBox;
  endMorph?.();
  if (!box.classList.contains("open") || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    apply();
    return;
  }
  const from = box.getBoundingClientRect().height;
  apply();
  const scroll = box.querySelector<HTMLElement>(":scope > .popup-scroll");
  if (scroll) {
    scroll.classList.remove("popup-content-in");
    void scroll.offsetWidth;
    scroll.classList.add("popup-content-in");
  }
  const to = box.getBoundingClientRect().height;
  if (Math.abs(to - from) < 2) return;

  box.style.height = `${from}px`;
  void box.offsetHeight;
  box.style.transition = `height ${MORPH_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
  box.style.height = `${to}px`;
  const timer = setTimeout(() => endMorph?.(), MORPH_MS + 60);
  endMorph = () => {
    clearTimeout(timer);
    box.style.height = "";
    box.style.transition = "";
    endMorph = null;
  };
}

// --- Helpers ---

/** Create a button element for use in popups */
export function createPopupButton(
  text: string,
  className: string,
  onClick: () => void | Promise<unknown>,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = className;
  btn.textContent = text;
  const run = guardRepeat(onClick);
  btn.addEventListener("click", () => { void run(); });
  return btn;
}

/**
 * Show a simple alert popup with a title, message, and dismiss button.
 * SECURITY: messageHTML is injected via innerHTML. Any user-supplied content
 * must be escaped with escapeHTML() before being passed as messageHTML.
 */
export function showAlertPopup(
  title: string,
  messageHTML: string,
  buttonText: string = "Got it",
): void {
  replacePopup(createElement(AlertView, { title, messageHtml: messageHTML, buttonText, onDone: hidePopup }));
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
  replacePopup(createElement(ChoiceView, { title, body, actions: [
    { label: primary.label, primary: true, onClick: closeThen(primary.onClick) },
    { label: secondary.label, onClick: closeThen(secondary.onClick) },
  ] }));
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

  showPopup(createElement(ChoiceView, { title, body, actions: [
    { label: "Go back", onClick: hidePopup },
    { label: "Convert anyway", primary: true, onClick: () => { hidePopup(); onProceed(); } },
  ] }));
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

  showPopup(createElement(TypeFilterView, {
    choices,
    onKeep: (type) => {
      hidePopup();
      onProceed(files.filter(f => (f.type || "unknown") === type));
    },
    onBack: hidePopup,
  }));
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

  showPopup(createElement(UploadSummaryView, {
    title, limit,
    rows: results.map(r => ({ name: r.name, status: r.status, tag: r.status === "added" ? "Added" : SKIP_LABEL[r.reason] })),
    onDone: hidePopup,
  }));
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
  showPopup(createElement(UnsupportedView, {
    many: files.length > 1, ext, hint: LEGACY_OFFICE_HINT[ext.toLowerCase()], onDone: hidePopup,
  }));
}
