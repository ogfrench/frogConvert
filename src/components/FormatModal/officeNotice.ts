/**
 * The notice above Convert for Office files headed to PDF: it offers the engine
 * that keeps their layout, and runs its download.
 */
import { flushSync } from "react-dom";
import { createStore } from "../lib/createStore.ts";
import { allOptionsRef, selectedFromIndex, selectedToIndex } from "../store/store.ts";
import { convertView, updateConvertView } from "../ConvertCard/convertView.ts";
import { showToast } from "../Toast/Toast.tsx";
import { officeEngineSupport, officeEngineDownloadSize, downloadOfficeEngine, isOfficeEngineCached } from "../../core/officeEngine/officeEngine.ts";
import { formatBytes } from "../utils/index.ts";

export interface OfficeNotice {
  open: boolean;
  title: string;
  text: string;
  /** The desktop app uses an installed LibreOffice, so there the fix is a link and the notice can be put away. */
  desktop: boolean;
  /** The download button's label, or null where there is nothing to download. */
  download: string | null;
  /** Offers a conversion without the engine. */
  limited: boolean;
}

export const officeNotice = createStore<OfficeNotice>({
  open: false,
  title: "Prepare your high-quality PDF",
  text: "The Office engine preserves slides, images and selectable text. Download it once to convert locally on your device.",
  desktop: false,
  download: null,
  limited: false,
});

const update = (change: Partial<OfficeNotice>) => flushSync(() => officeNotice.set({ ...officeNotice.get(), ...change }));

/**
 * Office formats that LibreOffice can convert to PDF with high fidelity.
 * Must match the input formats declared in src/handlers/libreoffice.ts.
 */
const LIBREOFFICE_INPUT_EXTS = new Set([
  "pptx", "docx", "xlsx", "ppt", "odt", "odp", "ods"
]);

/** The browser engine supports modern Office formats only. */
const BROWSER_OFFICE_INPUTS = new Set(["pptx", "docx", "xlsx", "odt", "odp", "ods"]);

let dismissed = false;
let allowLimitedOnce = false;
let officeDownload: Promise<boolean> | null = null;
let officeDownloadController: AbortController | null = null;

const isDesktop = () => navigator.userAgent.includes("Electron");

export function isOfficePdfConversion(from: string, to: string): boolean {
  return LIBREOFFICE_INPUT_EXTS.has(from.toLowerCase()) && to.toLowerCase() === "pdf";
}

function hasOfficeHandler(inputExt: string): boolean {
  const formats = window.supportedFormatCache?.get("libreoffice");
  return Array.isArray(formats) && formats.some(f => f.from && f.format === inputExt);
}

export function dismissOfficeNotice(): void {
  dismissed = true;
  update({ open: false });
}

/** Shows or hides the notice for the chosen pair. */
export function updateOfficeNotice(from = "", to = ""): void {
  const inputExt = from.toLowerCase();
  const wanted = isOfficePdfConversion(inputExt, to) && !hasOfficeHandler(inputExt);
  if (!wanted || (dismissed && isDesktop())) {
    if (officeNotice.get().open) update({ open: false });
    return;
  }
  if (isDesktop()) {
    update({
      open: true,
      desktop: true,
      title: "Install LibreOffice for an exact PDF",
      text: "Without it this PDF will be a picture of your document, with no selectable text. frogConvert uses LibreOffice when it is installed on this computer: install it, then restart frogConvert. Nothing is uploaded.",
    });
    return;
  }
  update({ open: true });
  void offerBrowserEngine(inputExt);
}

/** The conversion action calls this before it reads files or chooses a route. */
export async function prepareOfficePdfConversion(inputExt: string, outputExt: string): Promise<"ready" | "limited" | "blocked"> {
  inputExt = inputExt.toLowerCase();
  if (!isOfficePdfConversion(inputExt, outputExt)) return "ready";
  if (allowLimitedOnce) {
    allowLimitedOnce = false;
    return "limited";
  }
  if (hasOfficeHandler(inputExt)) return "ready";
  // The desktop banner says the PDF will be a picture without LibreOffice, and
  // has no limited-conversion button to unblock it, so that is what it does.
  if (isDesktop()) return "limited";
  const support = BROWSER_OFFICE_INPUTS.has(inputExt) ? await officeEngineSupport() : "unsupported";
  if (support === "unsupported") {
    update({ open: true });
    return "blocked";
  }
  if (support === "available" && !(await installOfficeEngine())) return "blocked";
  if (support === "cached" && !(await activateOfficeEngine())) return "blocked";
  return hasOfficeHandler(inputExt) ? "ready" : "blocked";
}

/** Runs `convert` once without the engine. */
export function convertLimited(convert: () => void): void {
  allowLimitedOnce = true;
  convert();
  // A click rejected by the conversion reentrancy guard must not affect the next file.
  queueMicrotask(() => { allowLimitedOnce = false; });
}

/** The notice's button: starts the download, or stops the one that is running. */
export function toggleOfficeDownload(): void {
  if (officeDownloadController) officeDownloadController.abort();
  else void installOfficeEngine();
}

async function offerBrowserEngine(inputExt: string): Promise<void> {
  if (officeDownload) return;
  const extensionAt = (index: number | null) =>
    index === null ? "" : allOptionsRef.value[index]?.format.extension.toLowerCase();
  // The choice, or the engine's arrival, can overtake each await below.
  const stale = () => !officeNotice.get().open || hasOfficeHandler(inputExt)
    || extensionAt(selectedFromIndex.value) !== inputExt || extensionAt(selectedToIndex.value) !== "pdf";

  const support = await officeEngineSupport();
  if (stale()) return;

  if (support === "available" && BROWSER_OFFICE_INPUTS.has(inputExt)) {
    update({
      title: "Preserve your Office document",
      text: "Without the Office engine, layouts and images may be lost and text will not be selectable. Limited conversion is optional.",
    });
    const bytes = await officeEngineDownloadSize();
    if (stale() || officeDownload) return;
    const { button } = convertView.get();
    if (button.ready) updateConvertView({ button: { ...button, text: "Download engine & convert" } });
    update({
      title: "Get a high-quality PDF",
      text: "Download the Office engine once to preserve slides, images, formatting and selectable text as closely as possible. Conversion stays on this device. The engine can use around 1.5 GB of memory.",
      download: bytes ? `Download engine (${formatBytes(bytes)})` : "Download Office engine",
      limited: true,
    });
  } else if (support === "cached" && BROWSER_OFFICE_INPUTS.has(inputExt)) {
    update({
      title: "Office engine already downloaded",
      text: "The Office engine is stored on this device. Press Convert to initialize it and preserve the document layout.",
      download: null,
      limited: true,
    });
  } else {
    const modern = BROWSER_OFFICE_INPUTS.has(inputExt);
    update({
      title: modern ? "Office engine unavailable in this browser" : "This older Office format needs updating",
      text: modern
        ? "This browser cannot run the Office engine. Export a PDF from your Office app, or try the limited conversion below."
        : `Save this .${inputExt} file as a modern Office format first, or export a PDF from its original app. A limited conversion may lose layout and images.`,
      download: null,
      limited: true,
    });
  }
}

async function activateOfficeEngine(): Promise<boolean> {
  update({ text: "Preparing the Office engine..." });
  try {
    await new Promise<void>((resolve, reject) => {
      window.dispatchEvent(new CustomEvent("frog:office-engine-ready", {
        detail: { resolve, reject, refreshDuringConversion: true },
      }));
    });
    return true;
  } catch (err) {
    update({ text: `The Office engine could not start: ${err instanceof Error ? err.message : String(err)}. Try again or export from your Office app.` });
    return false;
  }
}

function installOfficeEngine(): Promise<boolean> {
  if (officeDownload) return officeDownload;
  const controller = new AbortController();
  officeDownloadController = controller;
  update({ download: "Stop download" });

  officeDownload = (async () => {
    try {
      if (!(await isOfficeEngineCached())) {
        await downloadOfficeEngine(({ loaded, total, stage }) => {
          const label = stage === "saving" ? "Saving Office engine"
            : stage === "unpacking" ? "Unpacking Office engine" : "Downloading Office engine";
          update({ text: `${label}: ${Math.floor((loaded / total) * 100)}%. You can continue using the app.` });
        }, controller.signal);
      }
      officeDownloadController = null;
      if (!(await activateOfficeEngine())) return false;
      update({ title: "Office engine ready", text: "Your Office files can now become high-quality PDFs on this device." });
      showToast("Office engine ready for PDF conversion.", "info", 6000);
      return true;
    } catch (err) {
      update({
        text: controller.signal.aborted
          ? "Download stopped. Your file has not been converted."
          : `Office engine download failed: ${(err instanceof Error ? err.message : String(err)).replace(/\.+$/, "")}. Try again.`,
      });
      return false;
    } finally {
      officeDownload = null;
      officeDownloadController = null;
      update({ download: "Try downloading again" });
    }
  })();
  return officeDownload;
}
