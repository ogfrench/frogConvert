import './styles/global.css';
import { mountTopBar } from "./components/TopBar/mountTopBar.tsx";
import { initTheme } from "./components/TopBar/theme.ts";
import { applyMode } from "./components/TopBar/formatMode.ts";
import { appModeStore, APP_MODES } from "./components/shell/appMode.ts";
import { initFrogsworth } from "./components/Frogsworth/FrogsworthWidget.ts";
import type { FormatHandler } from "./core/FormatHandler/FormatHandler.js";
import handlers, { loadBackgroundHandlers } from "./handlers";
type PdfWorkspaceModule = typeof import("./components/PdfWorkspace/PdfWorkspace.ts");
let _pdfWsPromise: Promise<PdfWorkspaceModule> | null = null;
let _pdfWsModule: PdfWorkspaceModule | null = null;
function getPdfWorkspace(): Promise<PdfWorkspaceModule> {
  // A failed chunk load is not remembered, so the next visit tries again.
  _pdfWsPromise ??= import("./components/PdfWorkspace/PdfWorkspace.ts").then(m => { _pdfWsModule = m; return m; })
    .catch((e) => { _pdfWsPromise = null; throw e; });
  return _pdfWsPromise;
}
type CompressWorkspaceModule = typeof import("./components/CompressWorkspace/CompressWorkspace.ts");
let _compressWsPromise: Promise<CompressWorkspaceModule> | null = null;
let _compressWsModule: CompressWorkspaceModule | null = null;
function getCompressWorkspace(): Promise<CompressWorkspaceModule> {
  _compressWsPromise ??= import("./components/CompressWorkspace/CompressWorkspace.ts").then(m => { _compressWsModule = m; return m; })
    .catch((e) => { _compressWsPromise = null; throw e; });
  return _compressWsPromise;
}
import { initRouter, navigateTo, type RouteState, type AppMode } from "./router.ts";
import { isTouchUi } from "./core/utils/touchUi.ts";
import { readFormatCache, writeFormatCache } from "./core/formatCacheStore.ts";

// Kick off TraversionGraph load immediately in the background - does not block paint.
// refreshUI() awaits this promise before calling .init(), so it's always ready in time.
const traversionGraphReady = import("./core/TraversionGraph/TraversionGraph.js").then(
  ({ TraversionGraph }) => { window.traversionGraph = new TraversionGraph(); }
);

import { formatToIdentifier } from "./core/TraversionGraph/TraversionGraph.js";
import { showToast } from "./components/Toast/Toast.tsx";

import {
  initFormatModal,
  initCategoryTabs,
  selectCategoryTab,
  initUploadZone,
  showPopup,
  hidePopup,
  createPopupButton,
  showUnsupportedFilePopup,
  closeFormatModal,
  setSelectedFormat,
  updateConvertButtonState,
  renderFormatOptions,
  filterFormats,
  showFileInUploadZone,
  showDetectedFormat,
  resetUploadZone,
  updateCategoryText,
  clearFormatSelection,
  initParallax,
  initFilesModal,
  initCustomCursor,
  currentFiles,
  activeCategory,
  selectedFromIndex,
  selectedToIndex,
  allOptionsRef,
  isLoadingPhase2,
  isLoadingHandlers,
  reachableIdentifiers,
  ui,
  formatDisplayName,
  buildAcceptString,
} from "./components/index.ts";
import { pdfQuality, formatMode } from "./components/store/store.ts";
import { preloadGhostscript } from "./tools/ghostscriptPreload.ts";
import { warmHandler } from "./conversion/workerClient.ts";
import {
  findMatchingFormat,
  initConvertButton,
  getIsConverting,
  setOnConversionEnd,
} from "./conversion/actions.ts";
import { triggerConfetti } from "./effects/Confetti/Confetti.ts";
import {
  markConvertDirty,
  flushConvertOnHide,
  tryRestoreConvertSession,
} from "./components/persistence/convertPersist.ts";
import CommonFormats from "./core/CommonFormats/CommonFormats.ts";
import { EXTERNAL_FILES_EVENT, type ExternalFilesDetail } from "./pwa/shareTargetConstants.ts";
import { COMPRESS_THESE_EVENT, MOBILE_BREAKPOINT } from "./constants/ui.ts";

import { initStaleShellRecovery } from "./pwa/staleShell.ts";

// Before the first dynamic import below. Reaching this line means every static
// import resolved, i.e. the shell loaded - which disarms the inline boot
// handler in src/pwa/bootRecovery.js and hands lazy-chunk failures to this one.
initStaleShellRecovery();

getPdfWorkspace().catch((e) => console.warn("[main] PDF workspace module load failed:", e));

// Last-line safety net for errors that escape every other catch site.
// Logs to console for dev, and shows a one-shot recovery popup so users
// get a way out of a stuck UI instead of a silent dead tab.
let recoveryPopupOpen = false;

/**
 * One line of what actually failed, or "" when there is nothing legible.
 *
 * This popup is the only thing a user on a phone can see of an error - there
 * is no console to open and nothing to copy - so "an unexpected error" left
 * every report of it unactionable, ours included. Truncated because the point
 * is a name to report, not a stack to read, and text-only so a message that
 * happens to contain markup cannot inject any.
 */
function errorSummary(reason: unknown): string {
  const raw = reason instanceof Error
    ? `${reason.name}: ${reason.message}`
    : typeof reason === "string" ? reason : "";
  const line = raw.replace(/\s+/g, " ").trim();
  if (!line) return "";
  return line.length > 160 ? line.slice(0, 157) + "..." : line;
}

function surfaceUnhandled(kind: string, reason: unknown) {
  console.error(`[main] ${kind}:`, reason);
  if (recoveryPopupOpen) return;
  try {
    recoveryPopupOpen = true;
    const h2 = document.createElement("h2");
    h2.textContent = "frogConvert hit an error";
    const p = document.createElement("p");
    p.textContent = "The app ran into an unexpected error. Reload to try again.";
    const summary = errorSummary(reason);
    if (summary) {
      const detail = document.createElement("span");
      detail.className = "muted-text";
      detail.textContent = summary;
      p.appendChild(document.createElement("br"));
      p.appendChild(detail);
    }
    const actions = document.createElement("div");
    actions.className = "popup-actions-footer";
    actions.appendChild(createPopupButton("Reload", "btn-primary", () => location.reload()));
    actions.appendChild(createPopupButton("Dismiss", "btn-secondary", () => {
      hidePopup();
      recoveryPopupOpen = false;
    }));
    showPopup([h2, p, actions]);
  } catch (popupErr) {
    // If the popup machinery itself failed we can't do much, leave the flag
    // armed so we don't loop, and keep the console log.
    console.error("[main] recovery popup failed:", popupErr);
  }
}
window.addEventListener("unhandledrejection", (ev) => surfaceUnhandled("unhandled promise rejection", ev.reason));
window.addEventListener("error", (ev) => surfaceUnhandled("uncaught error", ev.error ?? ev.message));

// --- Init UI ---

initTheme();
applyMode(formatMode.value);
initParallax();
initCustomCursor();
initFilesModal();

// Set device-appropriate browse hint ("or click to browse" vs "or tap to browse")
const browseHint = isTouchUi()
  ? "or tap to browse"
  : "or click to browse";
for (const el of document.querySelectorAll<HTMLElement>(".upload-hint")) {
  el.textContent = browseHint;
}

const onModeChanged = () => renderFormatOptions(allOptionsRef.value, activeCategory.value);
mountTopBar(document.getElementById("top-bar")!, {
  onPickAppMode: (mode) => pickAppMode(mode),
  onFormatModeChanged: onModeChanged,
});

initFormatModal(allOptionsRef.value, selectToFormat);

initCategoryTabs((category) => {
  activeCategory.value = category;
  updateCategoryText(currentFiles.value.length > 0);
  renderFormatOptions(allOptionsRef.value, activeCategory.value);
  if (selectedToIndex.value === null) {
    clearFormatSelection(activeCategory.value);
  }
  updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
  navigateTo('converter');
});

const mobileCategoryMq = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT}px)`);
const resetHiddenMobileCategory = () => {
  if (!mobileCategoryMq.matches || !activeCategory.value) return;
  selectCategoryTab("", { notify: false });
  activeCategory.value = "";
  if (ui.formatModal.classList.contains("open")) {
    renderFormatOptions(allOptionsRef.value, "");
    if (ui.formatSearch.value) filterFormats(ui.formatSearch.value);
  }
  if (selectedToIndex.value === null) clearFormatSelection("");
};
resetHiddenMobileCategory();
mobileCategoryMq.addEventListener("change", resetHiddenMobileCategory);

// --- App Mode Navigation (Converter ↔ PDF Editor) ---

const converterEls = ["hero-title", "category-tabs", "convert-card", "description"].map(id => document.getElementById(id)!);
const pdfWorkspaceEl = document.getElementById("pdf-workspace")!;
const pdfDescriptionEl = document.getElementById("pdf-description")!;
const compressWorkspaceEl = document.getElementById("compress-workspace")!;
const compressDescriptionEl = document.getElementById("compress-description")!;

/** Elements owned by each mode; everything not in the active list gets hidden. */
const MODE_SURFACES: Record<AppMode, HTMLElement[]> = {
  converter: converterEls,
  "pdf-editor": [pdfWorkspaceEl, pdfDescriptionEl],
  compress: [compressWorkspaceEl, compressDescriptionEl],
};

const bgEmojis = {
  converter: ["🖼️", "📝", "🎵", "🎥", "📖", "📊", "🎨", "💻", "📦"],
  "pdf-editor": ["📄", "✂️", "💧", "🔗", "🗂️", "📑", "🔖", "👁️", "📓"],
  compress: ["🗜️", "📉", "🤏", "🧳", "🥫", "🫙", "🍃", "🪄", "🧽"],
};
const bgEmojiSpans = document.querySelectorAll<HTMLSpanElement>("#bg-visuals .bg-pop span");

function replayEntranceAnimations(roots: Element[]) {
  const pairs: [HTMLElement, string][] = [];
  for (const root of roots) {
    const all = [
      ...(root.matches('.entrance, .word-entrance') ? [root as HTMLElement] : []),
      ...root.querySelectorAll<HTMLElement>('.entrance, .word-entrance'),
    ];
    for (const el of all)
      pairs.push([el, el.classList.contains('entrance') ? 'entrance' : 'word-entrance']);
  }
  for (const [el, cls] of pairs) el.classList.remove(cls);
  if (pairs.length) void pairs[0][0].offsetHeight; // single reflow
  for (const [el, cls] of pairs) el.classList.add(cls);
}

function setAppMode(mode: AppMode) {
  appModeStore.set(mode);

  // Swap background emojis with pop animation
  const set = bgEmojis[mode as keyof typeof bgEmojis] ?? bgEmojis.converter;
  bgEmojiSpans.forEach((span, i) => {
    if (!set[i]) return;
    span.style.animationPlayState = "paused";
    span.style.transition = "scale 0.2s ease-in";
    span.style.scale = "0";
  });
  setTimeout(() => {
    bgEmojiSpans.forEach((span, i) => {
      if (!set[i]) return;
      span.textContent = set[i];
      span.style.transition = "scale 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)";
      span.style.scale = "1";
      setTimeout(() => {
        span.style.animationPlayState = "";
        span.style.scale = "";
        span.style.transition = "";
      }, 350);
    });
  }, 200);

  // Entering the PDF editor with compression already enabled means the next
  // save needs Ghostscript; start fetching it now rather than then.
  if (mode === "pdf-editor" && pdfQuality.value !== "lossless") preloadGhostscript();

  // Show the active mode's elements, hide every other mode's.
  for (const m of APP_MODES) {
    const visible = m === mode;
    for (const el of MODE_SURFACES[m]) el.style.display = visible ? "" : "none";
  }
  replayEntranceAnimations(MODE_SURFACES[mode]);

  // Lazy surfaces: init on enter, cleanup on leave. cleanup() preserves
  // module-level state (loaded files, page order, selections, watermark
  // settings, the compress batch) so users who toggle modes don't lose their
  // work. resetAll() is the destructive cousin and is not called here.
  // Only *entering* a mode pulls its chunk in; leaving cleans up through the
  // already-resolved module so a user who never opens a surface never
  // downloads it.
  if (mode === "pdf-editor") {
    getPdfWorkspace().then(ws => ws.initPdfWorkspace())
      .catch((e) => console.warn("[main] PDF workspace init failed:", e));
  } else {
    _pdfWsModule?.cleanup();
  }

  if (mode === "compress") {
    getCompressWorkspace().then(ws => ws.initCompressWorkspace())
      .catch((e) => console.warn("[main] Compress workspace init failed:", e));
  } else {
    _compressWsModule?.cleanup();
  }
}

function pickAppMode(mode: AppMode) {
  if (mode === appModeStore.get()) return;
  setAppMode(mode);
  navigateTo(mode);
}

// In-app deep links to another mode come through as an event so components can
// route without a handle on the shell.
window.addEventListener("frog:set-mode", (e) => {
  const mode = (e as CustomEvent<string>).detail as AppMode;
  if (APP_MODES.includes(mode)) pickAppMode(mode);
});

// --- Router (URL ↔ state sync) ---

function applyRoute(route: RouteState) {
  setAppMode(route.mode);
}

const initialRoute = initRouter(applyRoute);
if (initialRoute.mode !== 'converter') {
  applyRoute(initialRoute);
}

initUploadZone(
  (files) => {
    const matchIndex = findMatchingFormat(files, allOptionsRef.value);

    // If no match found and we're not in the middle of a "cold start" loading phase,
    // block the upload and show an unsupported file popup.
    if (matchIndex < 0 && !isLoadingHandlers.value && !isLoadingPhase2.value) {
      showUnsupportedFilePopup(files);
      return;
    }

    showFileInUploadZone(files);
    // Almost every conversion of audio or video runs through FFmpeg, so start
    // its 32 MB load now rather than on the Convert click.
    const inMime = matchIndex >= 0 ? allOptionsRef.value[matchIndex].format.mime ?? "" : "";
    if (/^(video|audio)\//.test(inMime)) warmHandler("FFmpeg");

    if (matchIndex >= 0) {
      selectedFromIndex.value = matchIndex;
      showDetectedFormat(allOptionsRef.value[matchIndex].format.format, files.length);

    } else {
      selectedFromIndex.value = null;
    }
    computeReachability();
    updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
  },
  () => {
    selectedFromIndex.value = null;
    selectedToIndex.value = null;
    clearFormatSelection(activeCategory.value);
    computeReachability();
    resetUploadZone();
    updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
  },
);

function selectToFormat(index: number) {
  selectedToIndex.value = index;
  setSelectedFormat(index, allOptionsRef.value);
  updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
  markConvertDirty('manifest');
  // A conversion that ends in a PDF routes through Ghostscript, so start the
  // 16 MB fetch at format-pick time rather than when Convert is pressed.
  if (allOptionsRef.value[index]?.format.format?.toLowerCase() === "pdf") preloadGhostscript();
  closeFormatModal();
}

/**
 * Preselects the output format from `?to=` so a landing page can link
 * straight into the conversion it describes (/convert?from=heic&to=jpg).
 *
 * Only `to` is applied. The source format is detected from the file the user
 * drops, so there is nothing to preselect for `from` before that happens; it
 * stays in the URL for the landing page's own bookkeeping.
 *
 * Runs at most once, and only once the format list exists, since the format
 * list is what an index refers to.
 */
let queryPreselectApplied = false;
function applyQueryPreselect(): void {
  if (queryPreselectApplied || !allOptionsRef.value.length) return;
  const wanted = new URLSearchParams(location.search).get("to")?.trim().toLowerCase();
  if (!wanted) { queryPreselectApplied = true; return; }

  const index = allOptionsRef.value.findIndex(o =>
    o.format.to && (
      String(o.format.extension).toLowerCase() === wanted ||
      String(o.format.format).toLowerCase() === wanted
    ));
  if (index === -1) return; // may appear once Phase 2 handlers land

  queryPreselectApplied = true;
  selectToFormat(index);
}

// --- Popup (global) ---

window.showPopup = showPopup;
window.hidePopup = hidePopup;

// --- Format cache ---

window.supportedFormatCache = new Map();

window.printSupportedFormatCache = () => {
  const entries = [];
  for (const entry of window.supportedFormatCache) {
    entries.push(entry);
  }
  return JSON.stringify(entries, null, 2);
};

// --- Build option list ---

/** Synchronously populate allOptionsRef from already-loaded cache - no handler.init() calls. */
function populateFromCache(subset: FormatHandler[]) {
  for (const handler of subset) {
    const supportedFormats = window.supportedFormatCache.get(handler.name);
    if (!supportedFormats) continue;
    for (const format of supportedFormats) {
      if (!format.mime) continue;
      allOptionsRef.value.push({ format, handler });
    }
  }
}

/** Init only handlers not yet in cache, then add their formats to allOptionsRef. */
async function initCacheMissHandlers(subset: FormatHandler[]) {
  for (const handler of subset) {
    if (window.supportedFormatCache.has(handler.name)) continue;
    console.debug(`Cache miss for formats of handler "${handler.name}".`);
    try {
      await handler.init();
    } catch (_) { continue; }
    if (handler.supportedFormats) {
      window.supportedFormatCache.set(handler.name, handler.supportedFormats);
      console.info(`Updated supported format cache for "${handler.name}".`);
      let added = 0;
      for (const format of handler.supportedFormats) {
        if (!format.mime) continue;
        allOptionsRef.value.push({ format, handler });
        added++;
      }
      // Incrementally show formats as each handler loads (DOM render only, no graph rebuild)
      if (added > 0 && ui.formatModal.classList.contains("open")) {
        renderFormatOptions(allOptionsRef.value, activeCategory.value);
        if (ui.formatSearch.value) filterFormats(ui.formatSearch.value);
      }
    }
  }
}

function updateFileInputAccept() {
  ui.fileInput.accept = buildAcceptString(allOptionsRef.value);
}

function computeReachability() {
  const fromIdx = selectedFromIndex.value;
  if (fromIdx === null || !window.traversionGraph || window.traversionGraph.nodeCount === 0) {
    reachableIdentifiers.value = null;
    return;
  }
  const fromFormat = allOptionsRef.value[fromIdx].format;
  const reachable = window.traversionGraph.getReachableIdentifiers(formatToIdentifier(fromFormat));
  reachableIdentifiers.value = reachable;

  const toIdx = selectedToIndex.value;
  if (toIdx === null) return;
  const toOpt = allOptionsRef.value[toIdx];
  if (!toOpt || reachable.has(formatToIdentifier(toOpt.format))) return;

  const toName = toOpt.format.format.toUpperCase();
  const fromName = fromFormat.format.toUpperCase();
  selectedToIndex.value = null;
  clearFormatSelection(activeCategory.value);
  showToast(`${toName} isn't reachable from ${fromName}. Pick another format.`, "warn");
}

async function refreshUI() {
  updateFileInputAccept();
  await traversionGraphReady;
  window.traversionGraph.init(window.supportedFormatCache, handlers);
  computeReachability();
  renderFormatOptions(allOptionsRef.value, activeCategory.value);
  if (ui.formatModal.classList.contains("open")) {
    filterFormats(ui.formatSearch.value);
  }

  // Refresh convert button + notice banner (handler availability may have changed)
  updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);

  // Re-attempt format detection if a file is loaded but wasn't matched when uploaded
  if (currentFiles.value.length > 0 && selectedFromIndex.value === null) {
    const matchIndex = findMatchingFormat(currentFiles.value, allOptionsRef.value);
    if (matchIndex >= 0) {
      selectedFromIndex.value = matchIndex;
      showDetectedFormat(allOptionsRef.value[matchIndex].format.format, currentFiles.value.length);
      computeReachability();
      updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
    }
  }
}

// The browser Office engine finished downloading (FormatModal's notice). Its
// handler was initialised at startup with nothing to offer, so initialise it
// again now that the engine is in Cache Storage, and rebuild the graph so
// Office -> PDF routes through it from the next conversion on.
window.addEventListener("frog:office-engine-ready", (event) => {
  const detail = (event as CustomEvent<{
    resolve?: () => void;
    reject?: (error: Error) => void;
    refreshDuringConversion?: boolean;
  }>).detail;
  void (async () => {
    const lo = handlers.find(h => h.name === "libreoffice");
    if (!lo) throw new Error("LibreOffice handler is missing.");
    if (!lo.supportedFormats?.length) {
      window.supportedFormatCache.delete("libreoffice");
      await initCacheMissHandlers([lo]);
    }
    if (!lo.supportedFormats?.length) throw new Error("The Office engine could not initialize.");
    // The conversion preflight must await the rebuilt route graph before starting.
    if (getIsConverting() && !detail?.refreshDuringConversion) setOnConversionEnd(refreshUI);
    else await refreshUI();
  })().then(() => detail?.resolve?.(), err => {
    if (detail?.reject) detail.reject(err instanceof Error ? err : new Error(String(err)));
    else console.error("[Office engine] activation failed:", err);
  });
});

// --- Init ---

// Identifies the build that produced a persisted format cache. Injected by
// vite.config.js from `git rev-parse --short HEAD`, falling back to "dev" when
// git is unavailable, so local builds share one bucket, which is fine because
// the case that matters is a deploy changing under a returning user.
const BUILD_VERSION: string = (import.meta.env.VITE_COMMIT_SHA as string) || "dev";

// Hoisted ahead of the init IIFE so the synchronous localStorage-cache path
// at line ~473 can call attemptConvertRestore() without hitting a TDZ on this
// `let` (the function declaration itself hoists, but the variable does not).
let convertRestoreAttempted = false;

(async () => {
  isLoadingHandlers.value = true;
  updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);

  // Load cache: localStorage (this build only) → cache.json → nothing (cold start)
  let hasCache = false;
  const stored = readFormatCache(localStorage, BUILD_VERSION);
  if (stored) {
    window.supportedFormatCache = new Map(stored);
    hasCache = true;
  } else {
    // Either a cold start or a build change. readFormatCache has already
    // dropped the stale blob, so this is the path that picks up new formats.
    try {
      const cacheJSON = await fetch("cache.json", { signal: AbortSignal.timeout(5000) }).then(r => r.json());
      window.supportedFormatCache = new Map(cacheJSON);
      hasCache = true;
    } catch {
      console.info(
        "Missing supported format precache.\n\n" +
        "First load dynamically indexing supported formats list.",
      );
    }
  }

  if (hasCache) {
    // Warm load: populate format list from cache instantly, no handler.init() needed
    populateFromCache(handlers);
    refreshUI();
    attemptConvertRestore();
    applyQueryPreselect();
  }

  try {
    // Phase 1: lightweight core handlers - completes in <1s on cold start
    try {
      const sizeBefore = allOptionsRef.value.length;
      await initCacheMissHandlers(handlers);
      if (allOptionsRef.value.length > sizeBefore) {
        refreshUI();
      }
      console.debug(`Phase 1: ${handlers.length} core handlers loaded.`);
      attemptConvertRestore();
      applyQueryPreselect();
    } catch (e) {
      console.error("Phase 1 init failed:", e);
    }

    // Phase 2: heavy handlers (FFmpeg, ImageMagick, Pandoc) + background handlers
    const countBefore = handlers.length;
    try {
      isLoadingPhase2.value = true;
      if (ui.formatModal.classList.contains("open")) {
        renderFormatOptions(allOptionsRef.value, activeCategory.value);
        if (ui.formatSearch.value) filterFormats(ui.formatSearch.value);
      }
      await loadBackgroundHandlers();
      populateFromCache(handlers.slice(countBefore));
      await initCacheMissHandlers(handlers.slice(countBefore));
    } finally {
      isLoadingPhase2.value = false;
    }
    // Defer graph rebuild if a conversion is currently in progress to avoid sending a new
    // 'init' message to the route-search worker mid-pathfinding. The graph will be rebuilt
    // immediately after the conversion's finally block runs.
    if (!getIsConverting()) {
      refreshUI();
      attemptConvertRestore();
    } else {
      setOnConversionEnd(refreshUI);
    }
    // Persist cache for next page load, stamped with this build so the next
    // load can tell whether it is still current. writeFormatCache swallows
    // QuotaExceededError, which setItem raises synchronously when origin
    // storage is full and which would otherwise take the Phase-2 path down.
    writeFormatCache(localStorage, BUILD_VERSION, [...window.supportedFormatCache.entries()]);
    console.debug(`Phase 2: ${handlers.length - countBefore} background handlers loaded.`);
  } finally {
    isLoadingHandlers.value = false;
    updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
    document.body.classList.add("app-ready");  // dismiss cold-start splash overlay
  }
})();

// --- Conversion logic ---

// Connectivity changes the Convert button's waiting label, and nothing else
// repaints it - the handler load is already in flight and will not report
// again until it finishes. Cheap, and it means dropping off wifi mid-download
// says so instead of breathing forever.
if (typeof window !== "undefined") {
  const repaintForConnectivity = () =>
    updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
  window.addEventListener("online", repaintForConnectivity);
  window.addEventListener("offline", repaintForConnectivity);
}

initConvertButton();

// --- Session persistence: flush on hide, restore on cold start ---

function attemptConvertRestore(): void {
  // Run once, after handlers + format options are ready so target lookup works.
  if (convertRestoreAttempted) return;
  convertRestoreAttempted = true;
  void tryRestoreConvertSession({
    applyFiles: (files) => {
      currentFiles.value = files;
      // Drive the same downstream UI path as a fresh upload - detect format,
      // update convert button, paint upload zone - without re-saving.
      const matchIndex = findMatchingFormat(files, allOptionsRef.value);
      showFileInUploadZone(files);
      if (matchIndex >= 0) {
        selectedFromIndex.value = matchIndex;
        showDetectedFormat(allOptionsRef.value[matchIndex].format.format, files.length);
      } else {
        selectedFromIndex.value = null;
      }
      computeReachability();
      updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
    },
    applyTargetFormat: (formatKey) => {
      const idx = allOptionsRef.value.findIndex(o => o.format.format === formatKey);
      if (idx < 0) return;
      selectedToIndex.value = idx;
      setSelectedFormat(idx, allOptionsRef.value);
      updateConvertButtonState(selectedFromIndex.value, selectedToIndex.value);
    },
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushConvertOnHide();
  });
}
// pagehide is the canonical signal for "page is being unloaded" on mobile
// (visibilitychange isn't always raised when the OS kills a backgrounded
// tab). Fire-and-forget the async flush; browsers honour outstanding work
// for a brief grace window.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { void flushConvertOnHide(); });
}

initFrogsworth(() => {
  // Both read the same source. Asking the DOM for one and the state variable
  // for the other invites them to disagree, and inline styles are only correct
  // after the first setAppMode() anyway.
  const onPdf = appModeStore.get() === "pdf-editor";
  const onCompress = appModeStore.get() === "compress";
  // The converter's format selection is meaningless on the other surfaces, and
  // pick() prefers format quips whenever from/to are set - so clear them or the
  // frog talks about PNG while you're compressing.
  const from = !onPdf && !onCompress && selectedFromIndex.value !== null
    ? allOptionsRef.value[selectedFromIndex.value].format.format
    : null;
  const to = !onPdf && !onCompress && selectedToIndex.value !== null
    ? allOptionsRef.value[selectedToIndex.value].format.format
    : null;
  return {
    from,
    to,
    page: onCompress ? "compress" as const
      : onPdf ? "pdf-editor" as const
      : "convert" as const,
    pdfTool: onPdf ? _pdfWsModule?.getActiveTool() : undefined,
  };
});

// --- Footer Confetti ---

const footerConfettiBtn = document.querySelector("#footer-confetti-btn");
if (footerConfettiBtn) {
  footerConfettiBtn.addEventListener("click", () => {
    triggerConfetti();
  });

  const confettiMq = window.matchMedia("(max-width: 1100px), (max-height: 350px)");
  const updateConfettiPlacement = (mobile: boolean) => {
    footerConfettiBtn.classList.toggle("confetti-below-footer", mobile);
    document.body.appendChild(footerConfettiBtn);
  };
  updateConfettiPlacement(confettiMq.matches);
  confettiMq.addEventListener("change", (e) => updateConfettiPlacement(e.matches));
}

import { registerPWA } from "./pwa/registerSW";
import { initShareTargetAndLaunchQueue } from "./pwa/shareTarget";

registerPWA();
initShareTargetAndLaunchQueue();

// Web Share Target / launchQueue routing lives here because it needs
// app-mode state and the lazy PDF Workspace loader, both already in this file.
function isPdfFile(f: File): boolean {
  const pdfExt = `.${CommonFormats.PDF.extension}`;
  return f.type === CommonFormats.PDF.mime || f.name.toLowerCase().endsWith(pdfExt);
}

function deliverSharedToConverter(files: File[]) {
  if (appModeStore.get() !== "converter") {
    setAppMode("converter");
    navigateTo("converter");
  }
  // Re-fire as a real DragEvent so UploadZone's existing window-level listener
  // runs the full pipeline (size warnings, MIME filtering, file-type-mismatch
  // popup, markConvertDirty). Defer to the next microtask so we leave the
  // current event-handler call stack before the synthetic dispatch.
  queueMicrotask(() => {
    try {
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(f);
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    } catch (err) {
      console.warn("[main] could not deliver shared files to Converter:", err);
    }
  });
}

function deliverSharedToPdfEditor(files: File[]) {
  if (appModeStore.get() !== "pdf-editor") {
    setAppMode("pdf-editor");
    navigateTo("pdf-editor");
  }
  void getPdfWorkspace().then(ws => ws.ingestExternalFiles(files))
    .catch(err => console.warn("[main] could not deliver shared files to PDF Editor:", err));
}

function deliverSharedToCompress(files: File[]) {
  if (appModeStore.get() !== "compress") {
    setAppMode("compress");
    navigateTo("compress");
  }
  void getCompressWorkspace().then(ws => ws.ingestExternalFiles(files))
    .catch(err => console.warn("[main] could not deliver shared files to Compress:", err));
}

// "Open Compress" on the Converter's same-format signpost. Same delivery as a
// shared file, because it is the same job: switch surface, bring the files.
window.addEventListener(COMPRESS_THESE_EVENT, (e) => {
  const files = (e as CustomEvent<{ files?: File[] }>).detail?.files ?? [];
  if (!files.length) {
    // No files picked yet - the signpost can be reached from a bare format
    // choice. Still take them to the surface they asked for.
    if (appModeStore.get() !== "compress") { setAppMode("compress"); navigateTo("compress"); }
    return;
  }
  deliverSharedToCompress(files);
});

window.addEventListener(EXTERNAL_FILES_EVENT, (e) => {
  const files = (e as CustomEvent<ExternalFilesDetail>).detail?.files ?? [];
  if (files.length === 0) return;

  if (!files.every(isPdfFile)) {
    deliverSharedToConverter(files);
    return;
  }

  // All PDFs: three destinations want them. A shared scan is at least as
  // likely headed for Compress as for either of the others, so it gets a
  // seat rather than being reachable only by sharing, cancelling, and
  // switching modes by hand.
  const h2 = document.createElement("h2");
  h2.textContent = files.length === 1 ? "Open shared PDF" : `Open ${files.length} shared PDFs`;
  const p = document.createElement("p");
  p.textContent = "Edit (merge, organize, watermark), convert to another format, or compress?";
  const actions = document.createElement("div");
  actions.className = "popup-actions-footer";
  actions.appendChild(createPopupButton("Edit", "btn-primary", () => {
    hidePopup(); deliverSharedToPdfEditor(files);
  }));
  actions.appendChild(createPopupButton("Convert", "btn-secondary", () => {
    hidePopup(); deliverSharedToConverter(files);
  }));
  actions.appendChild(createPopupButton("Compress", "btn-secondary", () => {
    hidePopup(); deliverSharedToCompress(files);
  }));
  showPopup([h2, p, actions]);
});

