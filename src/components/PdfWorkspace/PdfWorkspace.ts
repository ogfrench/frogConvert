import './PdfWorkspace.css';
import { createElement } from 'react';
import { paint } from '../lib/paint.ts';
import {
  MergePanel, OrganizePanel, WatermarkPanel, wmStyleIsDefault, extractBtnText,
  type FileActions, type MergeActions, type OrganizeActions, type WatermarkActions,
} from './PdfPanels.tsx';
import Sortable from 'sortablejs';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { loadEditablePdf } from '../../tools/pdfSource.ts';
import type { PageEntry, SourceFile } from '../../tools/types.ts';
import { getNextFileId, bumpNextFileId, getNextPageId, bumpNextPageId } from '../../tools/types.ts';
import { createPersistor } from '../persistence/createPersistor.ts';
import { clearSession, type StoredSession, type PdfWorkspacePayload } from '../persistence/sessionStore.ts';
import { merge } from '../../tools/pdfMerge.ts';
import { extract } from '../../tools/pdfExtract.ts';
import { organize } from '../../tools/pdfOrganize.ts';
import { PdfEditCancelled, checkpoint } from '../../tools/cancellation.ts';
import {
  watermark,
  hexToRgb,
  placementCoords,
  tilePositions,
  rotatedOrigin,
  WatermarkValidationError,
  WATERMARK_DEFAULTS,
  type PdfWatermarkOptions,
} from '../../tools/pdfWatermark.ts';
import { renderPageThumbnail, renderPageBitmap, clearThumbnailCache, mockBlankPageThumb, mockPageThumb } from '../../tools/pdfThumbnails.ts';
import { downloadFile, downloadAsZip, timestampForFilename } from '../../conversion/download.ts';
import { isTouchUi } from '../../core/utils/touchUi.ts';
import { showToast } from '../Toast/Toast.tsx';
import { Icons } from '../icons.ts';
import { showPopup, hidePopup, replacePopup, createPopupButton, showConfirmPopup, showUploadSummaryPopup, type UploadResult } from '../Popup/Popup.ts';
import { formatBytes, escapeHTML, shortenFileName, ensureMinDuration, announce } from '../utils/index.ts';
import { toUserErrorInfo, appendSupportContact, FEEDBACK_CONTACT_TEXT } from '../../core/userText/userErrors.ts';
import { createDancingFrog } from '../Frogsworth/DancingFrog.ts';
import { celebrateOnPopup } from '../../effects/Confetti/Confetti.ts';
import { ui, updateScrollLock, pdfQuality } from '../store/store.ts';
import {
  compressPdfOutputs,
  cancelPdfOutputCompression,
  resetPdfOutputCompression,
  wasPdfOutputCompressionCancelled,
} from '../../conversion/compressPdfOutput.ts';
import { formatProgress, liveLine, reassuranceLine, elapsedSuffix } from '../../conversion/progressStatus.ts';
import type { ProgressEvent } from '../../core/FormatHandler/FormatHandler.ts';
import { MAX_TOTAL_FILE_SIZE, ABSOLUTE_MAX_FILES } from '../../constants/ui.ts';
import {
  session, sessionHooks, markDirty, history, redoStack, clearHistory, pushHistory, undo, redo,
  onFilesMutated, onFilesReordered, moveSelection, selectedOrgIndices, parsePageRange, setToRangeString,
  WM_DEFAULTS, wmKey, wmIsSelected, wmSelectIdx, wmDeselectIdx, wmSelectedSize, wmAllKeys,
  wmEffectivePagesFor, wmSelectedToRangeString, wmParseRangeToSelection, wmSyncWithFiles,
  wmRebuildFlatPages, wmBadgeText, type Tool, type WmSettings,
} from './pdfSession.ts';


// Organize state (persists across tab switches)







let _autoScrollFrame: number | null = null;
let _autoScrollY = 0;
const _onAutoScrollPointerMove = (e: PointerEvent) => { _autoScrollY = e.clientY; };

function startAutoScroll(leftCard: HTMLElement): void {
  _autoScrollY = 0;
  document.addEventListener('pointermove', _onAutoScrollPointerMove, { passive: true });
  document.addEventListener('pointerup', stopAutoScroll, { once: true, capture: true });
  const SENSITIVITY = 200;
  const SPEED = 16;
  const tick = () => {
    const rect = leftCard.getBoundingClientRect();
    const topBound = Math.max(rect.top, 0);
    const botBound = Math.min(rect.bottom, window.innerHeight);
    const distTop = _autoScrollY - topBound;
    const distBot = botBound - _autoScrollY;
    if (distTop < SENSITIVITY && distTop >= 0)
      window.scrollBy(0, -SPEED * (1 - distTop / SENSITIVITY));
    if (distBot < SENSITIVITY && distBot >= 0)
      window.scrollBy(0,  SPEED * (1 - distBot / SENSITIVITY));
    _autoScrollFrame = requestAnimationFrame(tick);
  };
  _autoScrollFrame = requestAnimationFrame(tick);
}

function stopAutoScroll(): void {
  if (_autoScrollFrame) { cancelAnimationFrame(_autoScrollFrame); _autoScrollFrame = null; }
  document.removeEventListener('pointermove', _onAutoScrollPointerMove);
}

// ---------------------------------------------------------------------------
// Multi-drag visuals (shared between merge + organize Sortable instances)
// ---------------------------------------------------------------------------

function applyMultiDragVisuals(
  container: HTMLElement,
  itemSelector: string,
  getId: (el: HTMLElement) => number,
  draggedId: number,
  selectionSet: Set<number>,
): void {
  requestAnimationFrame(() => {
    const ghost = document.querySelector('.sortable-fallback') as HTMLElement;
    if (ghost) {
      const badge = document.createElement('span');
      badge.className = 'ws-ghost-count';
      badge.textContent = String(selectionSet.size);
      ghost.appendChild(badge);
    }
  });
  container.querySelectorAll<HTMLElement>(itemSelector).forEach(el => {
    const id = getId(el);
    if (!isNaN(id) && id !== draggedId && selectionSet.has(id)) {
      el.classList.add('ws-multi-drag-hidden');
    }
  });
}

function clearMultiDragVisuals(container: HTMLElement): void {
  container.querySelectorAll('.ws-multi-drag-hidden').forEach(el =>
    el.classList.remove('ws-multi-drag-hidden'));
}

function setKeyboardMode(on: boolean): void {
  document.body.classList.toggle('ws-keyboard-mode', on);
}


// Dragging an unselected item resets the selection to just that item. Shared
// invariant across the Organize and Merge Sortable `onStart` handlers, then
// the `onEnd` branches decide between single- and multi-drag off a correct
// selection state.
function stompDragSelection<T>(set: Set<T>, id: T, onChanged: () => void): void {
  if (set.has(id)) return;
  set.clear();
  set.add(id);
  onChanged();
}

function refreshMergeUi(): void {
  updateMergeSelectionVisuals();
  if (mergeSidebarCard) updateMergeSidebarContent(mergeSidebarCard);
  if (mergeMobileTray) updateMergeSidebarContent(trayScroll(mergeMobileTray));
}

// Bumped on every applyPayload, Clear and Replace all. In-flight async work (thumbnail renders,
// pdfjs base bitmap renders) keys against this and bails when stale, so a
// late callback can't write into the wrong PageEntry array.
let renderGeneration = 0;

const persistor = createPersistor<PdfWorkspacePayload>({
  kind: 'pdfWorkspace',
  buildPayload: () => ({
    activeTool: session.activeTool,
    files: session.files.map(f => ({ id: f.id, name: f.name, size: f.size, pageCount: f.pageCount })),
    pages: session.pages.map(p => ({
      type: p.type,
      sourceFileId: p.sourceFileId,
      sourcePageNum: p.sourcePageNum,
      rotation: p.rotation,
      blankPageSize: p.blankPageSize,
      originalPos: p.originalPos,
      pageId: p.pageId,
    })),
    selected: [...session.selected],
    selectedFiles: [...session.selectedFiles],
    wmSelected: [...session.wmSelected],
    wmSettings: { ...session.wmSettings },
  }),
  currentFileIds: () => session.files.map(f => f.id),
  getBytesForId: (id) => {
    const f = session.files.find(x => x.id === id);
    if (!f) throw new Error(`PdfWorkspace: no file with id ${id}`);
    return f.bytes;
  },
  isPristine: () => session.files.length === 0,
  applyPayload: (payload, bytesById) => {
    const missing = payload.files.filter(f => !bytesById.has(f.id));
    if (missing.length) {
      showToast('Saved session was incomplete and could not be restored.', 'warn', 6000);
      return false;
    }
    // Invalidate any in-flight thumbnail / preview callbacks before we swap
    // the pages/files arrays out from under them.
    renderGeneration++;
    session.files = payload.files.map(meta => ({
      id: meta.id,
      name: meta.name,
      size: meta.size,
      pageCount: meta.pageCount ?? 0,
      bytes: bytesById.get(meta.id)!,
      firstPageThumb: null,
    }));
    session.pages = (payload.pages as any[]).map(p => ({
      type: p.type,
      sourceFileId: p.sourceFileId,
      sourcePageNum: p.sourcePageNum,
      rotation: p.rotation,
      blankPageSize: p.blankPageSize,
      originalPos: p.originalPos,
      // Pre-pageId payloads have no pageId; mint a fresh one so identity is
      // valid going forward (selection, if positional, gets translated below).
      pageId: typeof p.pageId === 'number' ? p.pageId : getNextPageId(),
      thumbnail: null,
    })) as PageEntry[];
    let maxPageId = 0;
    const validPageIds = new Set<number>();
    for (const p of session.pages) {
      validPageIds.add(p.pageId);
      if (p.pageId > maxPageId) maxPageId = p.pageId;
    }
    if (session.pages.length > 0) bumpNextPageId(maxPageId + 1);
    // Selection: payloads whose pages carry pageIds store pageIds; older ones
    // stored array indices. Decide from the pages, not the selected values -
    // one stale id must not reinterpret a whole pageId set as positions.
    const rawSelected: number[] = payload.selected ?? [];
    const payloadHasPageIds = (payload.pages as any[]).some(p => typeof p.pageId === 'number');
    if (payloadHasPageIds) {
      session.selected = new Set(rawSelected.filter(v => validPageIds.has(v)));
    } else {
      // Legacy positional: translate via index lookup against the just-rebuilt
      // pages array.
      const sel = new Set<number>();
      for (const i of rawSelected) {
        if (i >= 0 && i < session.pages.length) sel.add(session.pages[i].pageId);
      }
      session.selected = sel;
    }
    session.selectedFiles = new Set(payload.selectedFiles ?? []);
    session.wmSettings = { ...WM_DEFAULTS, ...payload.wmSettings };
    // Rebuild the watermark flat-page index against the restored files so
    // legacy positional payloads can be translated.
    wmRebuildFlatPages();
    const restored = new Set<string>();
    for (const v of payload.wmSelected ?? []) {
      if (typeof v === 'string') {
        restored.add(v);
      } else if (typeof v === 'number' && v >= 0 && v < session.wmFlatPages.length) {
        // Legacy: positional flat-index. Translate against the rebuilt array.
        restored.add(wmKey(session.wmFlatPages[v]));
      }
    }
    session.wmSelected = restored;
    session.knownFileIds = new Set(session.files.map(f => f.id));
    session.wmLastClicked = -1;
    session.activeTool = payload.activeTool;
    session.lastClickedIdx = -1;
    clearHistory();
    session.organizeInitialized = session.pages.length > 0;
    if (session.files.length > 0) bumpNextFileId(Math.max(...session.files.map(f => f.id)) + 1);
    syncTabsUI(session.activeTool);
    renderActiveTool();
    if (session.pages.length > 0) kickPageThumbs(session.pages);
    return true;
  },
});

sessionHooks.dirty = (scope) =>
  scope === 'files' ? persistor.markFilesDirty() : persistor.markManifestDirty();
sessionHooks.flatPagesRebuilt = () => wmDisposeBitmaps();

function showResumePopup(stored: StoredSession<PdfWorkspacePayload>): void {
  const fileCount = stored.payload.files.length;
  const totalPages = stored.payload.files.reduce((s, f) => s + (f.pageCount ?? 0), 0);
  const summary = `${fileCount} PDF${fileCount === 1 ? '' : 's'} · ${totalPages} page${totalPages === 1 ? '' : 's'}`;
  showConfirmPopup(
    'Resume your last session?',
    summary,
    { label: 'Resume', onClick: async () => {
      const ok = await persistor.resume(stored);
      if (ok) showToast('Session restored', 'info', 3000);
    }},
    { label: 'Start fresh', onClick: () => { void clearSession(stored.sessionId); } },
  );
}

async function tryRestoreSession(): Promise<void> {
  const result = await persistor.tryRestore();
  if (result.status === 'orphan') showResumePopup(result.stored);
}


let mobileActionBtn: HTMLElement | null = null;
let mobileExtractBtn: HTMLElement | null = null;
let gridEl: HTMLElement | null = null;
let mergeGridContainer: HTMLElement | null = null;
let mergeSidebarCard: HTMLElement | null = null;
let mergeMobileTray: HTMLElement | null = null;
let organizeMobileTray: HTMLElement | null = null;

/** Mobile trays use an outer `.ws-tray` (rounded card, clips overflow) plus an
 *  inner `.ws-tray-scroll` that holds content and owns the scrollbar. This
 *  keeps the scrollbar inside the rounded corner instead of protruding. */
function trayScroll(tray: HTMLElement): HTMLElement {
  return tray.querySelector<HTMLElement>(':scope > .ws-tray-scroll') ?? tray;
}
let sortableInstance: Sortable | null = null;
let pendingMultiDrag: { pages: PageEntry[]; dragIdx: number } | null = null;
let thumbnailObserver: IntersectionObserver | null = null;
let initialized = false;

let lastEnterSignature = '';
function shouldEnter(sig: string): boolean {
  if (lastEnterSignature === sig) return false;
  lastEnterSignature = sig;
  return true;
}

let lastPdfResult: { bytes: Uint8Array; name: string }[] = [];
let lastPdfZipName: string | null = null;

/**
 * What the optional compression pass did to the save that just finished, or
 * null when it had nothing to report.
 *
 * The setting is sticky (`pdfQuality` persists), the default is Original
 * quality, and the success modal used to read identically either way. So
 * someone who picked Smallest file once, for one scan, kept re-compressing
 * every document they edited afterwards with nothing on screen to say so.
 * Three quite different outcomes - shrank by half, came back no smaller and
 * was discarded by the keep-threshold, failed and was swallowed by the
 * never-throws rule - all produced the same sentence.
 */
let lastPdfCompression: { before: number; after: number; skipped: boolean } | null = null;

/**
 * The one place a finished job hands its output over.
 *
 * Every tool used to assign `lastPdfResult` and `lastPdfZipName` itself, which
 * meant nine copies of the same two lines and nine places to remember when
 * something has to happen to every result. The optional output compression is
 * exactly that something: routing it through here means merge, organize,
 * watermark and extract all honour the Compression setting without any of them
 * knowing it exists.
 *
 * At Original quality (the default) this is the same two assignments as before.
 */
async function setPdfResult(
  results: { bytes: Uint8Array; name: string }[],
  zipName: string | null,
): Promise<{ bytes: Uint8Array; name: string }[]> {
  const level = pdfQuality.value;
  resetPdfOutputCompression();
  let skipButton: HTMLElement | null = null;
  if (level !== 'lossless' && results.length > 0) {
    // The popup still reads "Stitching your pages..." from whichever job called
    // us. Compressing a big scan takes seconds, and a message describing work
    // that already finished reads as a hang. Best-effort: no popup, no update.
    const note = document.querySelector<HTMLElement>('.ws-processing p');
    if (note) {
      note.textContent = results.length > 1
        ? `Compressing ${results.length} PDFs. The first one takes a little longer.`
        : 'Compressing your PDF. The first one takes a little longer.';
    }
    // The heading moves with it. Left saying "Merging..." over a body about
    // compression, the two lines describe different jobs and the one that has
    // already finished is the one shouted in bold.
    const heading = document.querySelector<HTMLElement>('.ws-processing h2');
    if (heading) heading.textContent = 'Compressing...';
    // A way out. Worst case here is the first-ever use on a large scan over a
    // slow line: a 16 MB engine fetch, a WASM compile and the pass itself,
    // behind a spinner whose only other exit was the 10-minute worker timeout.
    //
    // Safe by construction: the edit finished before this step started, so
    // skipping hands back the finished document uncompressed - precisely what
    // Original quality would have produced. Nothing the user asked for is lost.
    skipButton = addSkipCompressionButton();
  }
  // Both totals are to hand right here - the documents going in, and the ones
  // coming out - so nothing has to be threaded through the engine to report
  // them. Measured across the batch, because that is what the user saved.
  const before = results.reduce((n, r) => n + r.bytes.byteLength, 0);
  // Live status in the popup's own subtext, using the same formatter and the
  // same 9s/3s rhythm as Convert and Compress. Ghostscript reports a real
  // percentage - including, on first use, the download of its own ~16 MB engine
  // - and all of it used to be discarded here.
  const startedAt = Date.now();
  const note = document.querySelector<HTMLElement>('.ws-processing p');
  let ticker: ReturnType<typeof setInterval> | null = null;
  let latest: ProgressEvent | undefined;
  let position = '';
  /**
   * The last thing Ghostscript actually said, held for the ticks where it says
   * nothing. Same reasoning as `sticky` in progressStatus.ts, and it matters
   * more here: this surface is one centred line rather than a stack of rows, so
   * a segment that comes and goes does not just blink, it shoves the rest of
   * the sentence sideways.
   */
  let sticky = '';
  const paint = () => {
    if (!note) return;
    // The clock sits after the reassurance, matching the modal: the engine's
    // own detail says what is happening, the clock says only how long it has
    // been happening, and the two do not share a slot. This surface is a
    // single line rather than the modal's stack, so "after" is literal here.
    // `elapsedSuffix` owns the "long enough to be worth saying" threshold, so
    // this line no longer starts its clock at 00:00 while the modal waits.
    const fresh = formatProgress(latest);
    if (fresh) sticky = fresh;
    const live = liveLine(sticky);
    const tail = reassuranceLine() + elapsedSuffix(Date.now() - startedAt);
    const line = live ? `${live} · ${tail}` : tail;
    note.textContent = position ? `${position} · ${line}` : line;
  };
  if (note) ticker = setInterval(paint, 1000);
  try {
    lastPdfResult = await compressPdfOutputs(results, level, (p, index, total) => {
      latest = p;
      position = total > 1 ? `PDF ${index + 1} of ${total}` : '';
      paint();
    });
  } finally {
    if (ticker) clearInterval(ticker);
    skipButton?.remove();
  }
  const after = lastPdfResult.reduce((n, r) => n + r.bytes.byteLength, 0);
  const skipped = level !== 'lossless' && wasPdfOutputCompressionCancelled();
  // Nothing to say at Original quality, and nothing to say when the pass ran
  // and kept the original: "compressed, 0% smaller" is worse than silence.
  lastPdfCompression =
    level === 'lossless' || (after >= before && !skipped)
      ? null
      : { before, after, skipped };
  lastPdfZipName = zipName;
  return lastPdfResult;
}

/**
 * The one clause the success modal adds about compression, or "".
 *
 * Deliberately a clause on the existing sentence rather than a card or a
 * second modal: this is a footnote to a save that already succeeded, and the
 * Compress surface is where a full report belongs.
 */
function compressionNote(c = lastPdfCompression): string {
  if (!c) return '';
  const saved = c.before - c.after;
  if (c.skipped) {
    // Skipping is safe by construction - the edit finished first - so this
    // says what the user has rather than dressing it up as a failure. A batch
    // stopped part-way still saved something, and that is worth stating.
    return saved > 0
      ? ` Compression stopped early, after ${escapeHTML(formatBytes(saved))}.`
      : ' Compression skipped, your pages are untouched.';
  }
  return ` Compressed ${escapeHTML(formatBytes(c.before))} → ${escapeHTML(formatBytes(c.after))}.`;
}

/** Cancel control for the optional compression step, added to the live popup. */
function addSkipCompressionButton(): HTMLElement | null {
  const wrap = document.querySelector<HTMLElement>('.ws-processing');
  if (!wrap) return null;
  const actions = el('div', { className: 'popup-actions-footer' });
  const btn = el('button', {
    className: 'btn-secondary',
    textContent: 'Skip compression',
    type: 'button',
  }) as HTMLButtonElement;
  btn.addEventListener('click', () => {
    btn.disabled = true;
    btn.textContent = 'Finishing up...';
    cancelPdfOutputCompression();
  });
  actions.appendChild(btn);
  wrap.appendChild(actions);
  return actions;
}

let toolContent: HTMLElement;
let fileInput: HTMLInputElement;
let errorEl: HTMLElement;

/**
 * Whether the next successful pick replaces the file list instead of appending.
 *
 * One `<input type=file>` serves + Add, every dropzone and Replace all, and a
 * cancelled picker fires no event at all - so a flag set at click time would
 * survive a cancel and silently turn the next + Add into a replace. Routing
 * every caller through `openPicker` means the flag is rewritten on each open,
 * so the last button pressed is always the one that decides.
 */
let replaceOnPick = false;

function openPicker(multiple: boolean, replace = false): void {
  replaceOnPick = replace;
  fileInput.multiple = multiple;
  fileInput.click();
}

const EAGER_LIMIT = 50;

const MAX_FILES = ABSOLUTE_MAX_FILES;
const MAX_TOTAL_PAGES = 300;

// ---------------------------------------------------------------------------
// Init + Tab switching
// ---------------------------------------------------------------------------

/** Called through the lazy workspace module when saving session state.
 * @runtimewired
 */
export function getActiveTool(): Tool { return session.activeTool; }

/**
 * Public entry for files arriving from outside the PDF Editor UI (Web Share
 * Target, future File Handlers). Mounts the workspace if the user hasn't
 * been here yet, then delegates to the standard `handleFiles` pipeline so
 * MAX_FILES / MAX_TOTAL_FILE_SIZE / MAX_TOTAL_PAGES caps + the upload-summary
 * popup behave identically to a regular drop.
 * @runtimewired
 */
export function ingestExternalFiles(files: File[]): void {
  if (!files.length) return;
  if (!initialized) initPdfWorkspace();
  void handleFiles(files);
}

// Sync tab DOM with the active tool. Updates the .active class, aria-selected,
// and tabindex (roving - only the selected tab is keyboard-tabbable). The
// tabpanel's aria-labelledby tracks the active tab so SR announces the panel
// header correctly after a switch.
function syncTabsUI(t: Tool) {
  const tabs = document.getElementById('pdf-editor-tabs');
  if (!tabs) return;
  for (const b of tabs.querySelectorAll<HTMLButtonElement>('.cat-tab')) {
    const isActive = b.dataset.tool === t;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', String(isActive));
    b.tabIndex = isActive ? 0 : -1;
  }
  document.getElementById('pdf-tool-content')?.setAttribute('aria-labelledby', `pdf-tab-${t}`);
}

/** Called through the lazy workspace module when entering PDF mode.
 * @runtimewired
 */
export function initPdfWorkspace() {
  // First-call setup wires document-level listeners and resolves DOM refs.
  // Subsequent calls (after cleanup() on app-mode switch) skip wiring and
  // just remount the active tool - module state is preserved.
  if (initialized) {
    renderActiveTool();
    return;
  }
  initialized = true;
  // Async, non-blocking - empty state still paints first if no session exists.
  void tryRestoreSession();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void persistor.flushOnHide();
    });
  }
  // pagehide for mobile / OS-killed-tab cases visibilitychange misses.
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => { void persistor.flushOnHide(); });
  }

  toolContent = document.getElementById('pdf-tool-content')!;
  fileInput = document.getElementById('workspace-file-input') as HTMLInputElement;
  errorEl = document.getElementById('workspace-error')!;

  // Apply pending tool
  const tabs = document.getElementById('pdf-editor-tabs')!;
  syncTabsUI(session.activeTool);

  tabs.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('.cat-tab') as HTMLButtonElement | null;
    if (!btn || btn.classList.contains('active')) return;
    session.activeTool = btn.dataset.tool as Tool;
    syncTabsUI(session.activeTool);
    renderActiveTool();
    markDirty('manifest');
  });

  // Arrow-key roving navigation across the tablist
  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const buttons = Array.from(tabs.querySelectorAll<HTMLButtonElement>('.cat-tab'));
    const current = buttons.findIndex(b => b.dataset.tool === session.activeTool);
    if (current < 0) return;
    let next = current;
    if (e.key === 'ArrowLeft') next = (current - 1 + buttons.length) % buttons.length;
    else if (e.key === 'ArrowRight') next = (current + 1) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    e.preventDefault();
    session.activeTool = buttons[next].dataset.tool as Tool;
    syncTabsUI(session.activeTool);
    buttons[next].focus();
    renderActiveTool();
    markDirty('manifest');
  });

  fileInput.addEventListener('change', () => {
    const replacing = replaceOnPick;
    replaceOnPick = false;
    if (fileInput.files?.length) handleFiles(Array.from(fileInput.files), replacing);
    fileInput.value = '';
  });

  document.addEventListener('keydown', handleGlobalKeydown);

  // Track the virtual keyboard so the fixed mobile toolbar can slide above it.
  // Without this, focusing the watermark text input or page-range input on iOS
  // hides the Export/Download button behind the keyboard.
  if (typeof window !== 'undefined' && window.visualViewport) {
    const vv = window.visualViewport;
    let lastKb = '';
    const updateKbOffset = () => {
      const kb = window.innerHeight - vv.height - vv.offsetTop;
      const next = kb > 50 ? `${kb}px` : '0px';
      if (next === lastKb) return;
      lastKb = next;
      document.documentElement.style.setProperty('--kb-offset', next);
    };
    vv.addEventListener('resize', updateKbOffset);
    vv.addEventListener('scroll', updateKbOffset);
    updateKbOffset();
  }

  renderActiveTool();
}

function repaintAfterHistory(): void {
  renderOrganizeView();
  kickPageThumbs(session.pages);
}

function handleGlobalKeydown(e: KeyboardEvent) {
  if (!initialized || session.activeTool !== 'organize') return;
  // An empty grid still answers Ctrl+Z when deleting every page emptied it.
  if (!session.pages.length && !history.length) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
    if (!history.length) return;
    e.preventDefault();
    if (undo()) repaintAfterHistory();
  } else if (
    (e.ctrlKey || e.metaKey) &&
    (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
  ) {
    if (!redoStack.length) return;
    e.preventDefault();
    if (redo()) repaintAfterHistory();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (!session.selected.size) return;
    e.preventDefault();
    deleteSelected();
  } else if (e.key === 'Escape') {
    if (!session.selected.size) return;
    e.preventDefault();
    session.selected.clear();
    updateSelectionVisuals();
    updateSidebar();
    syncRangeInput();
    markDirty('manifest');
  }
}

function renderActiveTool() {
  cleanup();
  hideError();
  toolContent.innerHTML = '';
  toolContent.classList.remove('ws-empty-layout', 'ws-extract-layout');
  if (session.activeTool === 'merge') renderMergeView();
  else if (session.activeTool === 'watermark') renderWatermarkView();
  else renderOrganizeView();
}

// ---------------------------------------------------------------------------
// Shared sidebar primitives, used by all three tabs
// ---------------------------------------------------------------------------

interface SidebarFileRowOpts {
  /** Optional letter prefix (e.g. "A") shown before the filename. */
  letter?: string;
  /** Optional meta line below the filename (e.g. "12 pages · 1.2 MB"). */
  meta?: string;
  /** When set, render a × button that calls this on click. */
  onRemove?: () => void;
}

// Actions the sidebars share; the panels themselves are in PdfPanels.tsx.
const fileActions: FileActions = {
  add: () => openPicker(true),
  // No confirm: the list is only swapped once files come back from the picker.
  replaceAll: () => openPicker(true, true),
  clear: () => {
    showConfirmPopup(
      'Clear all files?',
      'Page order, rotations and watermark settings go with them.',
      {
        label: 'Clear',
        onClick: () => {
          // Counted before the reset, while there is still a number to report.
          const n = session.files.length;
          resetAll();
          announce(`Cleared ${n} ${n === 1 ? 'file' : 'files'}.`);
        },
      },
      { label: 'Keep them' },
    );
  },
};






// ---------------------------------------------------------------------------
// MERGE VIEW: file-level cards
// ---------------------------------------------------------------------------

function renderMergeView() {
  cleanup();
  toolContent.innerHTML = '';
  toolContent.classList.remove('ws-empty-layout', 'ws-extract-layout');

  if (session.files.length === 0) {
    renderEmptyState('Drop PDFs to merge', true);
    return;
  }

  toolContent.classList.add('ws-extract-layout');

  const enter = shouldEnter('merge-full') ? ' ws-content-enter' : '';

  // Left card: file grid
  const leftCard = el('div', { className: 'card-base ws-grid-card' + enter });
  mergeGridContainer = el('div', { className: 'ws-file-cards' });
  leftCard.appendChild(mergeGridContainer);

  // Right card: sidebar
  mergeSidebarCard = el('div', { className: 'card-base ws-sidebar-card' + enter });
  mergeSidebarCard.id = 'merge-sidebar';

  toolContent.appendChild(leftCard);
  toolContent.appendChild(mergeSidebarCard);

  // Mobile toolbar + tray
  appendMobileToolbar_merge(leftCard);
  updateMergeContent();
}

function updateMergeContent() {
  if (!mergeGridContainer) { renderMergeView(); return; }
  if (session.files.length === 0) { renderMergeView(); return; }

  sortableInstance?.destroy();
  sortableInstance = null;
  mergeGridContainer.innerHTML = '';
  for (const sf of session.files) mergeGridContainer.appendChild(createFileCard(sf));

  const addCard = createDropzone('Drop more PDFs', true);
  addCard.classList.add('ws-file-card');
  mergeGridContainer.appendChild(addCard);

  sortableInstance = new Sortable(mergeGridContainer, {
    animation: 200, delay: 150, delayOnTouchOnly: true,
    forceFallback: true,
    fallbackOnBody: true,
    scroll: false,
    ghostClass: 'ws-ghost',
    draggable: '.ws-file-card:not(.ws-dropzone)',
    filter: '.ws-file-remove, .ws-file-list-remove',
    preventOnFilter: true,
    onStart: (evt) => {
      startAutoScroll(mergeGridContainer!.parentElement as HTMLElement);
      const draggedCard = evt.item as HTMLElement;
      const draggedFid = Number(draggedCard.dataset.fileId);
      if (isNaN(draggedFid)) return;
      stompDragSelection(session.selectedFiles, draggedFid, refreshMergeUi);

      if (session.selectedFiles.size > 1) {
        applyMultiDragVisuals(mergeGridContainer!, '.ws-file-card', c => Number(c.dataset.fileId), draggedFid, session.selectedFiles);
      }
    },
    onEnd: (evt) => {
      stopAutoScroll();
      clearMultiDragVisuals(mergeGridContainer!);
      if (evt.oldIndex == null || evt.newIndex == null || evt.oldIndex === evt.newIndex) return;
      const draggedCard = evt.item as HTMLElement;
      const draggedFid = Number(draggedCard.dataset.fileId);

      if (session.selectedFiles.size > 1) {
        const movingSet = new Set(session.selectedFiles);
        const moving = session.files.filter(f => movingSet.has(f.id));
        const domOrder = [...mergeGridContainer!.querySelectorAll<HTMLElement>('.ws-file-card:not(.ws-dropzone)')]
          .map(c => Number(c.dataset.fileId));
        const dropDomIdx = domOrder.indexOf(draggedFid);
        const kept = session.files.filter(f => !movingSet.has(f.id));
        const prevInDom = dropDomIdx > 0 ? domOrder[dropDomIdx - 1] : null;
        let insertAt = 0;
        if (prevInDom != null && !movingSet.has(prevInDom)) {
          insertAt = kept.findIndex(f => f.id === prevInDom) + 1;
        } else {
          for (let i = dropDomIdx - 1; i >= 0; i--) {
            if (!movingSet.has(domOrder[i])) {
              insertAt = kept.findIndex(f => f.id === domOrder[i]) + 1;
              break;
            }
          }
        }
        kept.splice(insertAt, 0, ...moving);
        session.files = kept;
        onFilesReordered();
        updateMergeContent();
        return;
      }

      const [moved] = session.files.splice(evt.oldIndex, 1);
      session.files.splice(evt.newIndex, 0, moved);
      onFilesReordered();
      // Sortable already moved the DOM, keep the cards in place, just refresh
      // the sidebar (file-letter labels depend on order) and retune the delay
      // so momentum applies to the next drag.
      refreshMergeUi();
    },
  });

  if (mergeSidebarCard) updateMergeSidebarContent(mergeSidebarCard);
  if (mergeMobileTray) updateMergeSidebarContent(trayScroll(mergeMobileTray));

  if (mobileActionBtn) {
    mobileActionBtn.textContent = 'Merge PDF';
    mobileActionBtn.classList.toggle('disabled', session.files.length < 2);
    if (session.files.length < 2) mobileActionBtn.setAttribute('aria-disabled', 'true');
    else mobileActionBtn.removeAttribute('aria-disabled');
  }

  kickMergeThumbs();
}

const mergeActions: MergeActions = {
  ...fileActions,
  remove: (file) => removeMergeFiles(new Set([file.id])),
  removeSelected: () => { if (session.selectedFiles.size) removeMergeFiles(session.selectedFiles); },
  merge: () => { void handleMerge(); },
};

function updateMergeSidebarContent(sidebar: HTMLElement) {
  paint(sidebar, createElement(MergePanel, { actions: mergeActions }));
}

function removeMergeFiles(ids: Set<number>): void {
  session.files = session.files.filter(f => !ids.has(f.id));
  onFilesMutated();
  updateMergeContent();
  if (session.files.length) kickMergeThumbs();
}

async function handleMerge() {
  if (session.files.length < 2) return;
  await runWithPopup('Merging', 'Stitching your pages into one PDF. This only takes a moment.', 'Merge failed. Try removing a file and re-adding it.', async (signal) => {
    const r = await merge(session.files, signal);
    await setPdfResult([{ bytes: r.bytes, name: r.name }], null);
    return r;
  }, (r) => {
    showPdfSuccessModal(
      'PDF merged! \u{1F389}',
      `<b>${escapeHTML(shortenFileName(r.name, 32))}</b> is ready to download.`,
    );
  });
}

function createFileCard(sf: SourceFile): HTMLElement {
  const card = el('div', { className: 'ws-file-card' });
  card.dataset.fileId = String(sf.id);
  if (session.selectedFiles.has(sf.id)) card.classList.add('ws-file-selected');
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-pressed', String(session.selectedFiles.has(sf.id)));
  card.setAttribute('aria-label', sf.name);
  card.addEventListener('contextmenu', (e) => e.preventDefault());
  card.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.ws-file-remove, .ws-file-list-remove')) return;
    if (session.selectedFiles.has(sf.id)) session.selectedFiles.delete(sf.id);
    else session.selectedFiles.add(sf.id);
    updateMergeContent();
    markDirty('manifest');
  });

  const checkBadge = el('span', { className: 'ws-file-check floating-card-surface', innerHTML: Icons.check('0.75rem'), ariaHidden: 'true' });
  card.appendChild(checkBadge);

  const thumbWrap = el('div', { className: 'ws-file-thumb-wrap' });
  const thumb = el('div', { className: `ws-file-thumb${sf.firstPageThumb ? '' : ' ws-skeleton'}` });
  if (sf.firstPageThumb) setThumb(thumb, sf.firstPageThumb);
  thumbWrap.appendChild(thumb);

  card.appendChild(thumbWrap);

  if (session.files.length > 1) {
    const idx = session.files.indexOf(sf);
    const letter = String.fromCharCode(65 + (idx % 26));
    card.appendChild(el('span', { className: 'ws-file-badge floating-card-surface', textContent: letter }));
  }

  const info = el('div', { className: 'ws-file-info' });
  info.appendChild(el('span', { className: 'ws-file-name', textContent: sf.name, title: sf.name }));
  info.appendChild(el('span', { className: 'ws-file-meta', textContent: `${sf.pageCount} page${sf.pageCount !== 1 ? 's' : ''} · ${formatBytes(sf.size)}` }));
  card.appendChild(info);

  const removeBtn = el('button', { className: 'icon-btn ws-hover-reveal ws-file-remove floating-card-surface', innerHTML: Icons.x(), ariaLabel: 'Remove' });
  removeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    session.files = session.files.filter(f => f.id !== sf.id);
    onFilesMutated();
    updateMergeContent();
    if (session.files.length) kickMergeThumbs();
  });
  card.appendChild(removeBtn);

  return card;
}

const PAGE_THUMB_WIDTH = 320;

function kickMergeThumbs() {
  for (const sf of session.files) {
    if (sf.firstPageThumb) continue;
    const gen = renderGeneration;
    queueRender(sf.bytes, 1, (url) => {
      // Drop the result if applyPayload (or any other generational reset)
      // swapped the file array out from under this in-flight render.
      if (gen !== renderGeneration) return;
      sf.firstPageThumb = url;
      const cards = toolContent.querySelectorAll('.ws-file-card');
      const idx = session.files.indexOf(sf);
      if (idx >= 0 && cards[idx]) {
        const thumb = cards[idx].querySelector('.ws-file-thumb');
        if (thumb) setThumb(thumb, url);
      }
    }, PAGE_THUMB_WIDTH);
  }
}

function appendMobileToolbar_merge(_gridCard: HTMLElement) {
  const toolbar = el('div', { className: 'ws-toolbar' });
  const iconBtn = el('button', { className: 'icon-btn ws-toolbar-icon', ariaLabel: 'More options' });
  iconBtn.innerHTML = MORE_SVG;
  const actionBtn = el('button', { className: 'btn-primary toolbar-primary ws-toolbar-action', textContent: 'Merge PDF' });
  if (session.files.length < 2) { actionBtn.classList.add('disabled'); actionBtn.setAttribute('aria-disabled', 'true'); }
  actionBtn.addEventListener('click', handleMerge);
  toolbar.appendChild(actionBtn);
  toolbar.appendChild(iconBtn);
  document.body.appendChild(toolbar);
  mobileActionBtn = actionBtn;

  const tray = el('div', { className: 'ws-tray' });
  const scroll = el('div', { className: 'ws-tray-scroll' });
  tray.appendChild(scroll);
  mergeMobileTray = tray;
  updateMergeSidebarContent(scroll);
  const overlay = el('div', { className: 'ws-tray-overlay' });
  wireTrayToggle(tray, overlay, iconBtn);

  document.body.appendChild(overlay);
  document.body.appendChild(tray);
}

/**
 * Push wmSettings back into every mounted style control.
 *
 * Queries the document rather than one panel because the desktop sidebar and
 * the phone tray can both be mounted at once - the same reason the repeat
 * checkbox already syncs its siblings.
 */
function wmSyncStyleInputs() {
  const set = (selector: string, value: string) =>
    document.querySelectorAll<HTMLInputElement>(selector).forEach(i => { i.value = value; });
  // Each slider row carries data-wm; its slider and numeric twin take the same string.
  set('[data-wm="size"] input', String(session.wmSettings.fontSize));
  set('[data-wm="opacity"] input', String(Math.round(session.wmSettings.opacity * 100)));
  set('[data-wm="rotation"] input', String(session.wmSettings.rotation));
  set('.ws-wm-color-hex, .ws-wm-color-swatch', session.wmSettings.colorHex);
  document.querySelectorAll<HTMLInputElement>('.ws-wm-color-hex').forEach(i => {
    i.classList.remove('ws-input-error');
    i.removeAttribute('aria-invalid');
  });
  document.querySelectorAll<HTMLInputElement>('.ws-wm-repeat-checkbox')
    .forEach(c => { c.checked = session.wmSettings.repeat; });
}

/**
 * Every style edit does the same three things. Doing them in one place is what
 * stops a sixth control from forgetting to update the Reset button.
 */
function wmStyleChanged() {
  markDirty('manifest');
  wmKickVisible();
  document.querySelectorAll<HTMLElement>('.ws-wm-reset-row')
    .forEach(row => { row.hidden = wmStyleIsDefault(); });
}



// Selection is keyed by `${fileId}:${pageNum}` so it survives any change to
// flat-index ordering. wmFlatPages stays as the visual surrogate; helpers
// translate between idx and key.

// Tracks which file ids existed at the last mutation so onFilesMutated can
// auto-include new files' pages and prune removed files' keys.

                     // for shift-click range
let wmTextEncodeFont: { font: any; doc: PDFDocument } | null = null;
let wmGridEl: HTMLElement | null = null;
let wmObserver: IntersectionObserver | null = null;
// Per-page base bitmap. Rendered ONCE by pdfjs (lazy, on IO entry) and
// reused across every settings change. Key: `${fileId}:${pageNum}`. The
// preview composites this bitmap + a Canvas 2D watermark overlay synchronously
// on every kick - no PDF round-trip per slider tick.
const wmBaseBitmaps = new Map<string, { bitmap: ImageBitmap; pdfWidth: number; pdfHeight: number }>();
// fileId is monotonic (never reused), so on file removal stale entries are
// unreachable and would leak. Bound the map and evict oldest on insert.
// 200 × ~225 KB ≈ 45 MB ceiling for the bitmap cache.
const WM_BITMAP_CACHE_MAX = 200;
// rAF-coalesced redraw: multiple input events within one frame collapse to
// a single repaint at the next frame.
let wmRafId: number | null = null;
let watermarkMobileTray: HTMLElement | null = null;
// Per-panel id seq so desktop + mobile tray panels have unique ids for
// aria-describedby wiring (both can live in the DOM at the same time on
// mobile when the tray hasn't been opened yet).
let wmPanelSeq = 0;

/** Close every cached `ImageBitmap` and empty the map. */
function wmDisposeBitmaps() {
  for (const v of wmBaseBitmaps.values()) v.bitmap.close?.();
  wmBaseBitmaps.clear();
}

function wmResetForFiles() {
  // Catch up on any file mutations that bypassed onFilesMutated (e.g. organize
  // tab's add path appends pages directly without routing here). Idempotent:
  // a no-op if onFilesMutated already ran.
  wmSyncWithFiles();
  wmRebuildFlatPages();
  session.wmLastClicked = -1;
}

async function wmEnsureEncodeFont(): Promise<any | null> {
  if (wmTextEncodeFont) return wmTextEncodeFont.font;
  try {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    wmTextEncodeFont = { font, doc };
    return font;
  } catch {
    return null;
  }
}

// Encoding probe is cheap but called once per visible card on every kick;
// memoize so a 300-page grid runs encodeText() once per text change, not 300x.
let _wmTextEncodeProbe: { text: string; bad: boolean } | null = null;
function wmTextHasInvalidChars(): boolean {
  if (!wmTextEncodeFont) return false;
  if (_wmTextEncodeProbe?.text === session.wmSettings.text) return _wmTextEncodeProbe.bad;
  let bad = false;
  try { wmTextEncodeFont.font.encodeText(session.wmSettings.text); } catch { bad = true; }
  _wmTextEncodeProbe = { text: session.wmSettings.text, bad };
  return bad;
}

/** True iff Export will actually stamp pages (text set AND at least one page picked). */
function wmWillStamp(): boolean {
  return session.wmSettings.text.trim().length > 0 && wmSelectedSize() > 0;
}

function wmDownloadDisabled(): { disabled: boolean; reason?: string } {
  if (session.files.length === 0) return { disabled: true, reason: 'Add a PDF first' };
  // Invalid chars only block when we'd actually render text - empty text or
  // empty selection both fall through to source-PDF passthrough.
  if (wmWillStamp() && wmTextHasInvalidChars()) {
    return { disabled: true, reason: "Some characters can't be rendered. Try basic Latin text." };
  }
  return { disabled: false };
}

function handleWmTextInput(ti: HTMLInputElement) {
  session.wmSettings.text = ti.value;
  markDirty('manifest');
  const trimmed = session.wmSettings.text.trim();
  const charsInvalid = trimmed ? wmTextHasInvalidChars() : false;
  const empty = !trimmed;
  // chars-invalid is the only state that should paint the destructive ring;
  // empty is informational, not an error.
  document.querySelectorAll<HTMLInputElement>('.ws-wm-text-input').forEach(el => {
    if (el !== ti && el.value !== session.wmSettings.text) el.value = session.wmSettings.text;
    el.classList.toggle('ws-input-error', charsInvalid);
    if (charsInvalid) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
  });
  let next = '';
  if (charsInvalid) next = "Some characters can't be rendered. Try basic Latin text.";

  document.querySelectorAll<HTMLElement>('.ws-wm-text-error').forEach(e => {
    if (e.textContent !== next) e.textContent = next;

  });
  rebuildWatermarkPanelDownloadState();
  wmKickVisible();
}

/**
 * Schedule a redraw of every mounted card on the next animation frame.
 * Multiple input events within one frame collapse into a single repaint.
 * Pass `immediate` to redraw synchronously this turn.
 */
function wmKickVisible(immediate = false) {
  // Pure render kicker - markDirty is the responsibility of the call sites
  // that mutate wmSettings or wmSelected. Marking here would queue an IDB
  // write on every animation frame during slider drags.
  if (immediate) {
    if (wmRafId !== null) { cancelAnimationFrame(wmRafId); wmRafId = null; }
    wmFlushRedraw();
    return;
  }
  if (wmRafId !== null) return;
  wmRafId = requestAnimationFrame(() => {
    wmRafId = null;
    wmFlushRedraw();
  });
}

const wmKickVisibleImmediate = () => wmKickVisible(true);

/**
 * Frame-constant values for one repaint pass. All cards in a single
 * `wmFlushRedraw` share these, so they're computed once per frame instead of
 * once per card. `null` means "no overlay this frame" (text empty, contains
 * unrenderable chars, or font not ready yet).
 */
type WmFrame = {
  text: string;
  fontSize: number;
  opacity: number;
  rotation: number;
  repeat: boolean;
  wmW: number;
  wmH: number;
  fillStyle: string;
  radCanvas: number;
  // Per-(pageW, pageH) anchor list. Different pages may have different dims
  // (mixed PDF sizes), so anchors aren't fully frame-constant - but they're
  // identical across cards that share dims, which is the common case.
  tileCache: Map<string, ReadonlyArray<{ x: number; y: number }>>;
};

function wmBuildFrame(): WmFrame | null {
  const font = wmTextEncodeFont?.font;
  if (!font) return null;
  if (!session.wmSettings.text.trim() || wmTextHasInvalidChars()) return null;
  let color: { r: number; g: number; b: number };
  try { color = hexToRgb(session.wmSettings.colorHex); } catch { color = { r: 0.5, g: 0.5, b: 0.5 }; }
  return {
    text: session.wmSettings.text,
    fontSize: session.wmSettings.fontSize,
    opacity: session.wmSettings.opacity,
    rotation: session.wmSettings.rotation,
    repeat: session.wmSettings.repeat,
    wmW: font.widthOfTextAtSize(session.wmSettings.text, session.wmSettings.fontSize),
    wmH: font.heightAtSize(session.wmSettings.fontSize),
    fillStyle: `rgb(${Math.round(color.r * 255)}, ${Math.round(color.g * 255)}, ${Math.round(color.b * 255)})`,
    radCanvas: -(session.wmSettings.rotation * Math.PI) / 180,
    tileCache: new Map(),
  };
}

function wmFlushRedraw() {
  if (!wmGridEl) return;
  const noText = !session.wmSettings.text.trim() || wmTextHasInvalidChars();
  wmGridEl.classList.toggle('ws-wm-no-overlay', noText);
  // Font not loaded yet: kick the load and redraw once it's ready. Base
  // bitmaps still paint this frame because they don't need the font.
  if (!wmTextEncodeFont) {
    void wmEnsureEncodeFont().then(() => { if (wmGridEl) wmKickVisible(true); });
  }
  const frame = wmBuildFrame();
  wmGridEl.querySelectorAll<HTMLElement>('[data-wm-flat-idx]').forEach(card => {
    const idx = Number(card.dataset.wmFlatIdx);
    if (!Number.isNaN(idx)) void wmRenderCard(idx, frame);
  });
}

async function wmRenderCard(idx: number, frame: WmFrame | null) {
  const entry = session.wmFlatPages[idx];
  if (!entry || !wmGridEl) return;
  const sf = session.files.find(f => f.id === entry.fileId);
  const card = wmGridEl.querySelector<HTMLElement>(`[data-wm-flat-idx="${idx}"]`);
  const thumb = card?.querySelector<HTMLElement>('.ws-page-thumb');
  if (!sf || !card || !thumb) return;

  const key = `${entry.fileId}:${entry.pageNum}`;
  let base = wmBaseBitmaps.get(key);
  if (!base) {
    try {
      const result = await renderPageBitmap(sf.bytes, entry.pageNum, PAGE_THUMB_WIDTH);
      if (!result) return;
      // File mutation may have invalidated the entry mid-render. Drop the
      // bitmap rather than caching against a stale (fileId, pageNum) pair.
      const stillThere = session.wmFlatPages[idx];
      if (!stillThere || stillThere.fileId !== entry.fileId || stillThere.pageNum !== entry.pageNum) {
        result.bitmap.close?.();
        return;
      }
      base = result;
      wmBaseBitmaps.set(key, result);
      if (wmBaseBitmaps.size > WM_BITMAP_CACHE_MAX) {
        const oldest = wmBaseBitmaps.keys().next().value as string | undefined;
        if (oldest && oldest !== key) {
          wmBaseBitmaps.get(oldest)?.bitmap.close?.();
          wmBaseBitmaps.delete(oldest);
        }
      }
    } catch (e) {
      console.warn('[pdfWorkspace] watermark base render failed:', e);
      return;
    }
  }

  wmCompositeCard(card, thumb, idx, base, frame);
}

/**
 * Sync paint: blit base bitmap, then draw the watermark overlay if `frame` is
 * non-null and this card is selected. Reuses the engine's placement helpers
 * (`tilePositions`, `placementCoords`, `rotatedOrigin`) and the cached pdf-lib
 * Helvetica metrics so tile geometry matches the export pixel-for-pixel.
 */
function wmCompositeCard(
  card: HTMLElement,
  thumb: HTMLElement,
  idx: number,
  base: { bitmap: ImageBitmap; pdfWidth: number; pdfHeight: number },
  frame: WmFrame | null
) {
  const { bitmap, pdfWidth, pdfHeight } = base;
  const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  const cssW = PAGE_THUMB_WIDTH;
  const cssH = Math.round(cssW * (pdfHeight / pdfWidth));
  const pxW = Math.round(cssW * dpr);
  const pxH = Math.round(cssH * dpr);

  let canvas = thumb.querySelector<HTMLCanvasElement>('canvas');
  if (!canvas) {
    thumb.classList.remove('ws-skeleton');
    canvas = document.createElement('canvas');
    thumb.replaceChildren(canvas);
  }
  if (canvas.width !== pxW) canvas.width = pxW;
  if (canvas.height !== pxH) canvas.height = pxH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, pxW, pxH);
  ctx.drawImage(bitmap, 0, 0, pxW, pxH);

  const wmApplicable = !!frame && wmIsSelected(idx);
  card.classList.toggle('ws-wm-overlay-on', wmApplicable);
  if (!wmApplicable) return;

  const { text, fontSize, opacity, rotation, repeat, wmW, wmH, fillStyle, radCanvas, tileCache } = frame!;
  // Y-flip is applied at point conversion (not as a global transform) so
  // canvas glyph rasterization stays upright.
  const scale = pxW / pdfWidth;
  const dimKey = `${pdfWidth}x${pdfHeight}`;
  let anchors = tileCache.get(dimKey);
  if (!anchors) {
    anchors = repeat
      ? tilePositions({ pageW: pdfWidth, pageH: pdfHeight, wmW, wmH, rotationDegrees: rotation })
      : [placementCoords({ pageW: pdfWidth, pageH: pdfHeight, wmW, wmH, placement: 'center' })];
    tileCache.set(dimKey, anchors);
  }

  ctx.font = `${fontSize * scale}px Helvetica, Arial, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = fillStyle;
  ctx.globalAlpha = opacity;

  for (const a of anchors) {
    const origin = rotatedOrigin(a.x, a.y, wmW, wmH, rotation);
    const cx = origin.x * scale;
    const cy = pxH - origin.y * scale;
    ctx.save();
    ctx.translate(cx, cy);
    // PDF degrees positive = CCW visual; canvas radians positive = CW visual
    // (Y-down). `radCanvas` carries the sign flip.
    ctx.rotate(radCanvas);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function renderWatermarkView() {
  cleanup();
  toolContent.innerHTML = '';
  toolContent.classList.remove('ws-empty-layout', 'ws-extract-layout');

  wmResetForFiles();

  if (session.files.length === 0) {
    renderEmptyState('Drop PDFs to watermark', true);
    return;
  }

  toolContent.classList.add('ws-extract-layout');

  const enter = shouldEnter('watermark-full') ? ' ws-content-enter' : '';
  const leftCard = el('div', { className: 'card-base ws-grid-card ws-wm-preview-card' + enter });
  const rightCard = el('div', { className: 'card-base ws-sidebar-card ws-wm-panel-card' + enter });

  // ---- Left: 2-col page grid (Organize-style, capped at 2 cols) ----
  const grid = el('div', { className: 'ws-wm-page-grid' });
  session.wmFlatPages.forEach((_entry, idx) => {
    const card = el('div', {
      className: 'ws-page-card ws-wm-page-card',
      dataset: { wmFlatIdx: String(idx) },
      role: 'button',
      ariaPressed: String(wmIsSelected(idx)),
      ariaLabel: `Page ${wmBadgeText(idx)}`,
    });
    card.tabIndex = 0;
    if (wmIsSelected(idx)) card.classList.add('ws-page-selected');
    card.addEventListener('contextmenu', (e) => e.preventDefault());
    card.addEventListener('click', (e) => {
      wmToggleSelection(idx, (e as MouseEvent).shiftKey);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      wmToggleSelection(idx, e.shiftKey);
    });
    const watermarkedTag = el('span', { className: 'ws-wm-watermarked-tag floating-card-surface', textContent: 'Watermarked', ariaHidden: 'true' });
    card.appendChild(watermarkedTag);
    const thumbWrap = el('div', { className: 'ws-page-thumb-wrap' });
    const thumb = el('div', { className: 'ws-page-thumb ws-skeleton' });
    thumbWrap.appendChild(thumb);
    card.appendChild(thumbWrap);
    card.appendChild(el('span', { className: 'ws-page-badge floating-card-surface', textContent: wmBadgeText(idx), ariaHidden: 'true' }));
    grid.appendChild(card);
  });

  // Trailing "Drop more PDFs" dropzone card, same affordance as Merge / Organize.
  const addCard = createDropzone('Drop more PDFs', true);
  addCard.classList.add('ws-page-card', 'ws-wm-page-card');
  grid.appendChild(addCard);

  leftCard.appendChild(grid);
  wmGridEl = grid;

  // ---- Right: settings panel ----
  buildWatermarkPanel(rightCard);

  toolContent.appendChild(leftCard);
  toolContent.appendChild(rightCard);

  // Mobile toolbar (sticky bottom) + tray with the same settings panel.
  appendMobileToolbar_watermark(leftCard);

  // Observe cards: render lazily as they enter the viewport. Unobserve once
  // we kick a render so scroll-back doesn't re-trigger work; subsequent
  // re-renders (settings/selection change) go via wmKickVisible which
  // iterates every `[data-wm-flat-idx]` directly.
  wmObserver?.disconnect();
  wmObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const idx = Number((entry.target as HTMLElement).dataset.wmFlatIdx);
      if (!Number.isNaN(idx)) {
        void wmRenderCard(idx, wmBuildFrame());
        observer.unobserve(entry.target);
      }
    }
  }, { rootMargin: '200px' });
  grid.querySelectorAll<HTMLElement>('[data-wm-flat-idx]').forEach(c => wmObserver!.observe(c));

  // Lazy-embed Helvetica for input validation, then kick the visible cards
  // through their first paint.
  void (async () => {
    await wmEnsureEncodeFont();
    rebuildWatermarkPanelDownloadState();
    wmKickVisibleImmediate();
  })();
}

function appendMobileToolbar_watermark(_gridCard: HTMLElement) {
  const toolbar = el('div', { className: 'ws-toolbar ws-toolbar--watermark' });

  const inputWrap = el('div', { className: 'ws-prefix-input' });
  const inputLabel = el('span', { className: 'ws-prefix-input__label', textContent: 'Watermark', ariaHidden: 'true' });
  const quickInput = el('input', {
    type: 'text',
    className: 'ws-wm-text-input ws-prefix-input__field',
    value: session.wmSettings.text,
    maxLength: 200,
    placeholder: 'Watermark text',
    ariaLabel: 'Watermark text',
  }) as HTMLInputElement;
  quickInput.addEventListener('input', () => handleWmTextInput(quickInput));
  inputWrap.appendChild(inputLabel);
  inputWrap.appendChild(quickInput);
  toolbar.appendChild(inputWrap);

  const actionRow = el('div', { className: 'ws-toolbar-row' });
  const iconBtn = el('button', { className: 'icon-btn ws-toolbar-icon', ariaLabel: 'More options' });
  iconBtn.innerHTML = MORE_SVG;
  const actionBtn = el('button', { className: 'btn-primary toolbar-primary ws-toolbar-action ws-wm-download-btn', textContent: 'Export PDF' });
  actionBtn.addEventListener('click', handleWatermarkExport);
  actionRow.appendChild(actionBtn);
  actionRow.appendChild(iconBtn);
  toolbar.appendChild(actionRow);
  document.body.appendChild(toolbar);

  const tray = el('div', { className: 'ws-tray' });
  const scroll = el('div', { className: 'ws-tray-scroll' });
  tray.appendChild(scroll);
  watermarkMobileTray = tray;
  buildWatermarkPanel(scroll, { tray: true });
  const overlay = el('div', { className: 'ws-tray-overlay' });
  wireTrayToggle(tray, overlay, iconBtn);

  document.body.appendChild(overlay);
  document.body.appendChild(tray);
}

/** Refresh every range input on the page to mirror `wmSelected`. */
function wmSyncRangeInputs(errorState = false, typing?: HTMLInputElement) {
  const text = wmSelectedToRangeString();
  document.querySelectorAll<HTMLInputElement>('.ws-wm-range-input').forEach(ri => {
    if (ri === typing) return;
    if (!errorState && ri.value !== text) ri.value = text;
    ri.classList.toggle('ws-input-error', errorState);
    if (errorState) ri.setAttribute('aria-invalid', 'true');
    else ri.removeAttribute('aria-invalid');
  });
}

/** Refresh `.ws-page-selected` class on every visible card to match `wmSelected`. */
function wmUpdateSelectionVisuals() {
  if (!wmGridEl) return;
  wmGridEl.querySelectorAll<HTMLElement>('[data-wm-flat-idx]').forEach(card => {
    const idx = Number(card.dataset.wmFlatIdx);
    const sel = wmIsSelected(idx);
    card.classList.toggle('ws-page-selected', sel);
    card.setAttribute('aria-pressed', String(sel));
  });
}

/** Toggle / shift-range select and propagate to inputs + render. */
function wmToggleSelection(idx: number, shift: boolean) {
  if (shift && session.wmLastClicked >= 0) {
    const lo = Math.min(idx, session.wmLastClicked);
    const hi = Math.max(idx, session.wmLastClicked);
    for (let i = lo; i <= hi; i++) wmSelectIdx(i);
  } else {
    if (wmIsSelected(idx)) wmDeselectIdx(idx);
    else wmSelectIdx(idx);
  }
  session.wmLastClicked = idx;
  wmSelectionChanged();
}

const wmDownloadLabel = () => 'Export PDF';

const watermarkActions: WatermarkActions = {
  ...fileActions,
  remove: (file) => {
    session.files = session.files.filter(f => f.id !== file.id);
    onFilesMutated();
    withTrayPreserved(renderActiveTool);
  },
  rangeInput: (input) => {
    const text = input.value.trim();
    const parsed = text ? wmParseRangeToSelection(text) : new Set<string>();
    input.classList.toggle('ws-input-error', !parsed);
    if (!parsed) { input.setAttribute('aria-invalid', 'true'); return; }
    input.removeAttribute('aria-invalid');
    session.wmSelected = parsed;
    wmSelectionChanged(input);
  },
  selectAll: () => { session.wmSelected = wmAllKeys(); wmSelectionChanged(); },
  deselectAll: () => { session.wmSelected.clear(); wmSelectionChanged(); },
  textInput: (input) => handleWmTextInput(input),
  styleChanged: () => wmStyleChanged(),
  resetStyle: () => {
    const text = session.wmSettings.text;
    session.wmSettings = { ...WM_DEFAULTS, text };
    wmSyncStyleInputs();
    wmStyleChanged();
  },
  download: () => { void handleWatermarkExport(); },
};

function buildWatermarkPanel(panel: HTMLElement, opts: { tray?: boolean } = {}) {
  paint(panel, createElement(WatermarkPanel, { actions: watermarkActions, tray: opts.tray, seq: ++wmPanelSeq }));
  rebuildWatermarkPanelDownloadState();
}

/** After the watermarked page set changes. `typing` is left as the user has it. */
function wmSelectionChanged(typing?: HTMLInputElement): void {
  wmUpdateSelectionVisuals();
  wmSyncRangeInputs(false, typing);
  rebuildWatermarkPanelDownloadState();
  wmKickVisible();
  markDirty('manifest');
}


function rebuildWatermarkPanelDownloadState() {
  const state = wmDownloadDisabled();
  const label = wmDownloadLabel();
  const statusText = state.disabled ? (state.reason ?? '') : '';
  document.querySelectorAll<HTMLButtonElement>('.ws-wm-download-btn').forEach(dl => {
    if (dl.classList.contains('disabled') !== state.disabled) {
      dl.classList.toggle('disabled', state.disabled);
    }
    const ariaNow = dl.getAttribute('aria-disabled');
    if (state.disabled && ariaNow !== 'true') dl.setAttribute('aria-disabled', 'true');
    else if (!state.disabled && ariaNow !== null) dl.removeAttribute('aria-disabled');
    if (dl.textContent !== label) dl.textContent = label;
  });
  document.querySelectorAll<HTMLElement>('.ws-wm-status').forEach(status => {
    if (status.textContent !== statusText) status.textContent = statusText;
  });
}




async function handleWatermarkExport() {
  if (session.files.length === 0) return;
  const state = wmDownloadDisabled();
  if (state.disabled) {
    showError(state.reason ?? 'Cannot export');
    return;
  }

  if (session.files.length === 1) {
    void doWatermarkExportPerSource();
    return;
  }

  showExportSplitModal({
    title: (() => { const n = session.files.reduce((s, f) => s + f.pageCount, 0); return `Export ${n} page${n !== 1 ? 's' : ''} as`; })(),
    combinedLabel: 'Combined PDF',
    splitLabel: 'One PDF per source file',
    primary: 'split',
    onCombined: () => void doWatermarkExportCombined(),
    onSplit: () => void doWatermarkExportPerSource(),
  });
}

async function doWatermarkExportPerSource() {
  if (!wmWillStamp()) return doWatermarkPassthroughPerSource();

  let color;
  try {
    color = hexToRgb(session.wmSettings.colorHex);
  } catch (e: any) {
    showError(e?.message || 'Invalid color');
    return;
  }

  // Per-file: stamp the selected pages of each file. Files with no selected
  // pages are skipped (they'd just be passthroughs).
  const tasks: Array<{ file: SourceFile; opts: PdfWatermarkOptions }> = [];
  for (const f of session.files) {
    const pageNums = wmEffectivePagesFor(f);
    if (pageNums.length === 0) continue;
    tasks.push({
      file: f,
      opts: {
        source: { type: 'text', text: session.wmSettings.text, fontSize: session.wmSettings.fontSize, color },
        opacity: session.wmSettings.opacity,
        rotationDegrees: session.wmSettings.rotation,
        repeat: session.wmSettings.repeat,
        pageNums,
      },
    });
  }

  const isBatch = tasks.length > 1;
  const verb = isBatch ? `Watermarking ${tasks.length} PDFs` : 'Watermarking';
  // Outside the closure so a cancellation cannot take the finished ones with it.
  const results: { bytes: Uint8Array; name: string }[] = [];
  const zipName = `watermarked-pdfs-${timestampForFilename()}.zip`;

  await runWithPopup(
    verb,
    'Stamping your pages. This only takes a moment.',
    'Watermark failed. Try simpler text or fewer pages.',
    async (signal) => {
      for (const t of tasks) {
        const r = await watermark(t.file.bytes, t.file.name, t.opts, signal);
        results.push({ bytes: r.bytes, name: r.name });
      }
      await setPdfResult(results, isBatch ? zipName : null);
      return results;
    },
    (out) => {
      if (isBatch) {
        showPdfSuccessModal(
          `${out.length} PDFs watermarked! \u{1F389}`,
          `Your <b>${out.length}</b> watermarked PDFs are zipped up and ready to download.`,
        );
      } else {
        showPdfSuccessModal(
          'PDF watermarked! \u{1F389}',
          `<b>${escapeHTML(shortenFileName(out[0].name, 32))}</b> is ready to download.`,
        );
      }
    },
    1200,
    () => offerPartialPdfResult(results, zipName),
  );
}

/** Empty-text per-source path: emit each source file unchanged. */
async function doWatermarkPassthroughPerSource() {
  if (session.files.length === 0) return;
  const isBatch = session.files.length > 1;
  const verb = isBatch ? `Saving ${session.files.length} PDFs` : 'Saving';
  await runWithPopup(
    verb,
    'Empty watermark - saving the source PDFs unchanged.',
    'Save failed.',
    async () => {
      const results = session.files.map(f => ({ bytes: f.bytes, name: f.name }));
      await setPdfResult(results, isBatch ? `pdfs-${timestampForFilename()}.zip` : null);
      return results;
    },
    (results) => {
      if (isBatch) {
        showPdfSuccessModal(
          `${results.length} PDFs saved! \u{1F389}`,
          `Your <b>${results.length}</b> source PDFs are zipped up and ready to download.`,
        );
      } else {
        showPdfSuccessModal(
          'PDF saved! \u{1F389}',
          `<b>${escapeHTML(shortenFileName(results[0].name, 32))}</b> is ready to download.`,
        );
      }
    },
  );
}

/** Empty-text combined path: merge all source files into one PDF, no stamp. */
async function doWatermarkPassthroughCombined() {
  if (session.files.length === 0) return;
  await runWithPopup(
    'Saving',
    'Empty watermark - merging your files unchanged.',
    'Save failed.',
    async (signal) => {
      const merged = await merge(session.files, signal);
      return await setPdfResult([{ bytes: merged.bytes, name: merged.name }], null);
    },
    (results) => {
      showPdfSuccessModal(
        'PDF saved! \u{1F389}',
        `<b>${escapeHTML(shortenFileName(results[0].name, 32))}</b> is ready to download.`,
      );
    },
  );
}

/** Combined-mode Watermark export: merge all source files, stamp selected indices, save as one PDF. */
async function doWatermarkExportCombined() {
  if (!wmWillStamp()) return doWatermarkPassthroughCombined();

  let color;
  try {
    color = hexToRgb(session.wmSettings.colorHex);
  } catch (e: any) {
    showError(e?.message || 'Invalid color');
    return;
  }

  await runWithPopup(
    'Watermarking',
    'Merging your files and stamping the selected pages.',
    'Watermark failed. Try simpler text or fewer pages.',
    async (signal) => {
      const merged = await merge(session.files, signal);

      // Derive 1-indexed page numbers in merge order: walk files, accumulate
      // per-file offsets, emit (offset + pageNum) for every selected key.
      const pageNums: number[] = [];
      let offset = 0;
      for (const f of session.files) {
        for (let p = 1; p <= f.pageCount; p++) {
          if (session.wmSelected.has(`${f.id}:${p}`)) pageNums.push(offset + p);
        }
        offset += f.pageCount;
      }

      const r = await watermark(merged.bytes, session.files[0].name, {
        source: { type: 'text', text: session.wmSettings.text, fontSize: session.wmSettings.fontSize, color },
        opacity: session.wmSettings.opacity,
        rotationDegrees: session.wmSettings.rotation,
        repeat: session.wmSettings.repeat,
        pageNums,
      }, signal);
      return await setPdfResult([{ bytes: r.bytes, name: r.name }], null);
    },
    (results) => {
      showPdfSuccessModal(
        'PDF watermarked! \u{1F389}',
        `<b>${escapeHTML(shortenFileName(results[0].name, 32))}</b> is ready to download.`,
      );
    },
  );
}

// ---------------------------------------------------------------------------
// ORGANIZE VIEW: page-level (select, reorder, rotate, delete, extract)
// ---------------------------------------------------------------------------

function renderOrganizeView() {
  if (!initialized || !toolContent) return;
  const prevScroll = window.scrollY;
  cleanup();
  toolContent.innerHTML = '';
  toolContent.classList.remove('ws-empty-layout', 'ws-extract-layout');

  // Derive pages from files on first visit or when files changed
  if (!session.organizeInitialized || session.pages.length === 0) {
    session.pages = [];
    let pos = 0;
    for (const sf of session.files)
      for (let p = 1; p <= sf.pageCount; p++)
        session.pages.push({ type: 'source', sourceFileId: sf.id, sourcePageNum: p, thumbnail: null, rotation: 0, originalPos: ++pos, pageId: getNextPageId() });
    session.selected.clear();
    session.lastClickedIdx = -1;
    session.organizeInitialized = true;
    // Bring knownFileIds in sync so the next onFilesMutated computes a
    // correct delta (no spurious "all files added" replay).
    session.knownFileIds = new Set(session.files.map(f => f.id));
  }

  if (session.pages.length === 0) {
    renderEmptyState('Drop PDFs to organize', true);
    return;
  }

  toolContent.classList.add('ws-extract-layout');

  const enter = shouldEnter('organize-full') ? ' ws-content-enter' : '';

  // Left card: page grid
  const leftCard = el('div', { className: 'card-base ws-grid-card' + enter });
  const grid = el('div', { className: 'ws-page-cards' });
  gridEl = grid;

  session.pages.forEach((page, idx) => {
    const slot = el('div', { className: 'ws-page-slot' });
    slot.appendChild(createInsertBtn(idx));
    const card = createPageCard(page, idx);
    card.setAttribute('role', 'checkbox');

    card.setAttribute('aria-label', page.type === 'blank' ? 'Blank page' : `Page ${page.sourcePageNum}`);
    card.tabIndex = 0;
    slot.appendChild(card);
    grid.appendChild(slot);
  });
  updateSelectionVisuals();

  // Trailing insert button
  const trailing = el('button', { className: 'ws-page-insert-trailing', innerHTML: Icons.plus(), ariaLabel: 'Insert blank page at end' });
  trailing.dataset.insertAt = 'end';
  grid.appendChild(trailing);

  // Add more PDFs card. .ws-dropzone (from createDropzone) carries the
  // dashed-filled drop-target visual; .ws-page-card carries the grid-cell
  // shape. The two compose without an extra add-class.
  const addCard = createDropzone('Drop more PDFs', true);
  addCard.classList.add('ws-page-card');
  grid.appendChild(addCard);

  leftCard.appendChild(grid);

  grid.addEventListener('pointerdown', () => setKeyboardMode(false));
  grid.addEventListener('keydown', (e) => {
    if (e.key.startsWith('Arrow') || e.key === ' ' || e.key === 'Enter' || e.key === 'Tab') {
      setKeyboardMode(true);
    }
  });

  grid.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !session.selected.size) return;
    const card = (e.target as HTMLElement).closest('.ws-page-card') as HTMLElement | null;
    if (!card) return;
    e.preventDefault();
    const moved = moveSelection(e.key === 'ArrowUp' ? 'up' : 'down');
    if (moved) {
      renderOrganizeView();
      const firstIdx = selectedOrgIndices()[0];
      const next = gridEl?.querySelector<HTMLElement>(`.ws-page-card[data-page-idx="${firstIdx}"]`);
      next?.focus();
    }
  });

  grid.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-insert-at]');
    if (!btn) return;
    e.stopPropagation();
    const at = btn.dataset.insertAt === 'end' ? session.pages.length : Number(btn.dataset.insertAt);
    insertBlankPage(at);
  });

  // Event delegation: page selection
  grid.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('.ws-page-delete, .ws-page-rotate, .ws-page-insert, .ws-page-insert-trailing, .ws-dropzone, [data-insert-at]')) return;
    const card = target.closest('.ws-page-card') as HTMLElement | null;
    if (!card) return;
    const idx = Number(card.dataset.pageIdx);
    if (isNaN(idx)) return;

    toggleSelection(idx, e.shiftKey, e.ctrlKey || e.metaKey);
  });

  grid.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    const card = (e.target as HTMLElement).closest('.ws-page-card') as HTMLElement | null;
    if (!card) return;
    e.preventDefault();
    const idx = Number(card.dataset.pageIdx);
    if (isNaN(idx)) return;
    toggleSelection(idx, e.shiftKey, e.ctrlKey || e.metaKey);
  });

  sortableInstance = new Sortable(grid, {
    animation: 200, delay: 150, delayOnTouchOnly: true,
    forceFallback: true,
    fallbackOnBody: true,
    ghostClass: 'ws-ghost',
    draggable: '.ws-page-slot',
    scroll: false,
    filter: '.ws-page-delete, .ws-page-rotate, .ws-page-insert, .ws-page-plus',
    preventOnFilter: true,
    onStart: (evt) => {
      startAutoScroll(leftCard);
      const dragCard = evt.item.querySelector<HTMLElement>('.ws-page-card');
      const dragIdx = Number(dragCard?.dataset.pageIdx);
      const dragPageId = session.pages[dragIdx]?.pageId;
      pendingMultiDrag = null;

      if (dragPageId !== undefined) {
        stompDragSelection(session.selected, dragPageId, () => {
          updateSelectionVisuals();
          updateSidebar();
          syncRangeInput();
        });
      }

      // Multi-drag: capture state NOW (immune to mid-drag selection clearing)
      if (dragPageId !== undefined && session.selected.size > 1) {
        const multiPages = selectedOrgIndices().map(i => session.pages[i]);
        pendingMultiDrag = { pages: multiPages, dragIdx };

        const slotPageId = (slot: HTMLElement) =>
          session.pages[Number(slot.querySelector<HTMLElement>('.ws-page-card')?.dataset.pageIdx)]?.pageId ?? NaN;
        applyMultiDragVisuals(grid, '.ws-page-slot', slotPageId, dragPageId, session.selected);
      }

      grid.querySelectorAll('.ws-page-insert').forEach(b => b.remove());
    },
    onEnd: (evt) => {
      stopAutoScroll();
      clearMultiDragVisuals(grid);

      const multi = pendingMultiDrag;
      pendingMultiDrag = null;
      if (multi) {
        // Multi-drag: read DOM to find where dragged slot landed,
        // replace it with ALL selected pages in their original relative order
        const multiSet = new Set(multi.pages);
        const newOrder: PageEntry[] = [];
        grid.querySelectorAll<HTMLElement>('.ws-page-card').forEach(card => {
          const i = Number(card.dataset.pageIdx);
          if (isNaN(i)) return;
          if (i === multi.dragIdx) {
            newOrder.push(...multi.pages);
          } else if (session.pages[i] && !multiSet.has(session.pages[i])) {
            newOrder.push(session.pages[i]);
          }
        });

        if (newOrder.length === session.pages.length) {
          pushHistory();
          session.pages.length = 0;
          session.pages.push(...newOrder);
          // Selection follows pageIds; no remap needed.
        }
        renderOrganizeView();
        return;
      } else if (evt.oldIndex != null && evt.newIndex != null && evt.oldIndex !== evt.newIndex) {
        // Single drag: rebuild from DOM order
        const cards = grid.querySelectorAll<HTMLElement>('.ws-page-card');
        const reordered: PageEntry[] = [];
        cards.forEach((card) => {
          const i = Number(card.dataset.pageIdx);
          if (!isNaN(i) && session.pages[i]) reordered.push(session.pages[i]);
        });
        if (reordered.length === session.pages.length) {
          pushHistory();
          session.pages.length = 0;
          session.pages.push(...reordered);
          // Selection follows pageIds; no remap needed.
        }
      }
      // Full re-render to update badges with new positions
      renderOrganizeView();
    },
  });

  setupThumbnailObserver(leftCard, session.pages);

  // Right card: sidebar
  const rightCard = el('div', { className: 'card-base ws-sidebar-card' + enter });
  rightCard.id = 'pdf-sidebar';
  updateSidebarContent(rightCard);

  toolContent.appendChild(leftCard);
  toolContent.appendChild(rightCard);

  // Mobile toolbar
  appendMobileToolbar(leftCard);

  if (prevScroll) window.scrollTo(0, prevScroll);
  kickPageThumbs(session.pages);
}

/**
 * Tear down DOM-side state without losing module state. Use this on app-mode
 * switch out (e.g. from /pdf to /) so re-entering preserves files, page order,
 * selections, and watermark settings. resetAll() is the destructive cousin.
 * @runtimewired
 */
export function cleanup() {
  sortableInstance?.destroy();
  sortableInstance = null;
  thumbnailObserver?.disconnect();
  thumbnailObserver = null;
  setKeyboardMode(false);
  mobileActionBtn = null;
  mobileExtractBtn = null;
  gridEl = null;
  mergeGridContainer = null;
  mergeSidebarCard = null;
  mergeMobileTray = null;
  organizeMobileTray = null;
  // Watermark DOM refs. DOM is wiped by toolContent.innerHTML = ''. Bitmap
  // cache and encode font are intentionally NOT cleared so re-entering the tab
  // keeps thumbnails warm. The bitmap map is bounded by WM_BITMAP_CACHE_MAX
  // and invalidated on file mutation (wmRebuildFlatPages) or full reset.
  wmGridEl = null;
  wmObserver?.disconnect();
  wmObserver = null;
  watermarkMobileTray = null;
  if (wmRafId !== null) { cancelAnimationFrame(wmRafId); wmRafId = null; }
  // Remove body-appended mobile elements (toolbar, tray, overlay)
  document.querySelectorAll('.ws-toolbar, .ws-tray, .ws-tray-overlay').forEach(e => e.remove());
  // The lock is derived from `.ws-tray.ws-tray-open` existing, so deleting an
  // open tray without re-deriving it leaves `html.scroll-lock` - and its
  // `overflow-y: hidden` - applied with no sheet on screen and nothing left to
  // dismiss. Re-deriving here makes "the lock follows the tray" true by
  // construction instead of by every caller remembering.
  updateScrollLock();
}

function resetAll() {
  renderGeneration++;
  session.files = [];
  session.pages = [];
  session.selected.clear();
  session.selectedFiles.clear();
  session.lastClickedIdx = -1;
  session.organizeInitialized = false;
  clearHistory();
  setKeyboardMode(false);
  clearThumbnailCache();
  // Reset watermark state
  session.wmSettings = { ...WM_DEFAULTS };
  session.wmFlatPages = [];
  wmDisposeBitmaps();
  wmTextEncodeFont = null;
  if (wmRafId !== null) { cancelAnimationFrame(wmRafId); wmRafId = null; }
  // Drop the saved session so reload doesn't ghost-restore.
  persistor.clear();
  renderActiveTool();
}


/** Rebuild pages from original files, resets all reorder, rotation, deletion, blank inserts. */
function resetPages() {
  if (!session.files.length) return;
  session.organizeInitialized = false;
  renderActiveTool();
}

// ---------------------------------------------------------------------------
// Dropzone
// ---------------------------------------------------------------------------

function createDropzone(text: string, multi: boolean): HTMLElement {
  const zone = el('div', { className: 'ws-dropzone', role: 'button', ariaLabel: text });
  zone.tabIndex = 0;
  const hint = isTouchUi() ? "or tap to browse" : "or click to browse";
  zone.innerHTML = `<p class="upload-text">${text}</p><p class="upload-hint">${hint}</p>`;

  let dragRejecting: boolean | null = null;
  zone.addEventListener('click', () => openPicker(multi));
  zone.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    openPicker(multi);
  });
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    const items = Array.from(e.dataTransfer?.items ?? []);
    const rejecting = items.length > 0 && items.every(item => item.type && item.type !== 'application/pdf');
    if (rejecting === dragRejecting) return;
    dragRejecting = rejecting;
    zone.classList.toggle('drag-reject', rejecting);
    zone.classList.toggle('drag-over', !rejecting);
  });
  zone.addEventListener('dragleave', () => {
    dragRejecting = null;
    zone.classList.remove('drag-over');
    zone.classList.remove('drag-reject');
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    dragRejecting = null;
    zone.classList.remove('drag-over');
    zone.classList.remove('drag-reject');
    const dropped = Array.from(e.dataTransfer?.files ?? []).filter(
      f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (!dropped.length) { showToast("That's not a PDF. Drop a .pdf to edit it here.", 'warn', 8000); return; }
    handleFiles(multi ? dropped : [dropped[0]]);
  });

  return zone;
}

function createDropzoneCard(text: string, multi: boolean): HTMLElement {
  const card = el('div', { className: 'card-base ws-dropzone-card' });
  card.appendChild(createDropzone(text, multi));
  return card;
}


function renderEmptyState(text = 'Drop your PDFs here', multi = true) {
  toolContent.classList.add('ws-empty-layout');
  const card = createDropzoneCard(text, multi);
  if (shouldEnter(`${session.activeTool}-empty`)) card.classList.add('ws-content-enter');
  toolContent.appendChild(card);
}

// ---------------------------------------------------------------------------
// File handling
// ---------------------------------------------------------------------------

async function handleFiles(rawFiles: File[], replaceExisting = false) {
  const results: UploadResult[] = [];
  const parsed: SourceFile[] = [];

  for (const file of rawFiles) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
      parsed.push({
        id: getNextFileId(), name: file.name, size: file.size, bytes,
        pageCount: pdf.getPageCount(), firstPageThumb: null,
      });
    } catch (e) {
      console.warn('[pdfWorkspace] failed to read PDF:', file.name, e);
      results.push({ name: file.name, status: 'skipped', reason: 'load-error' });
    }
  }

  // Replace all measures its budgets against an empty workspace, since the
  // incoming set is about to become the whole list. Nothing is discarded yet -
  // the swap happens below, only once something has actually been accepted, so
  // a pick of unreadable or oversized PDFs leaves the user's files alone
  // instead of emptying the editor for nothing.
  const replacing = replaceExisting && parsed.length > 0;
  const base = replacing ? [] : session.files;

  let fileBudget = MAX_FILES - base.length;
  let sizeBudget = MAX_TOTAL_FILE_SIZE;
  let pageBudget = MAX_TOTAL_PAGES;
  for (const f of base) { sizeBudget -= f.size; pageBudget -= f.pageCount; }

  const accepted: SourceFile[] = [];
  for (const sf of parsed) {
    if (fileBudget <= 0)       { results.push({ name: sf.name, status: 'skipped', reason: 'file-limit' }); continue; }
    if (sizeBudget < sf.size)  { results.push({ name: sf.name, status: 'skipped', reason: 'too-large'  }); continue; }
    if (pageBudget <= 0)       { results.push({ name: sf.name, status: 'skipped', reason: 'page-limit' }); continue; }
    const pages = Math.min(sf.pageCount, pageBudget);
    accepted.push(pages === sf.pageCount ? sf : { ...sf, pageCount: pages });
    fileBudget -= 1;
    sizeBudget -= sf.size;
    pageBudget -= pages;
    results.push({ name: sf.name, status: 'added' });
  }

  if (results.some(r => r.status === 'skipped')) {
    showUploadSummaryPopup(results, {
      files: MAX_FILES,
      pages: MAX_TOTAL_PAGES,
      sizeBytes: MAX_TOTAL_FILE_SIZE,
    });
  }
  if (accepted.length === 0) return;

  if (replacing) {
    renderGeneration++;
    session.files = [];
    session.lastClickedIdx = -1;
    clearHistory();
    clearThumbnailCache();
    // `pages`, `selected`, `selectedFiles` and the watermark's flat page list
    // are deliberately left alone: onFilesMutated below diffs against
    // knownFileIds, sees every old id as removed and every new one as added,
    // and prunes them in the one place that already knows how.
  }

  session.files.push(...accepted);
  markDirty('files');

  // Single delta path: onFilesMutated does the surgical pages append + the
  // watermark/organize/file-selection updates against the prev knownFileIds
  // snapshot. The active-tool branches just handle render + thumb-kick.
  onFilesMutated();
  if (session.activeTool === 'organize') {
    renderOrganizeView();
    kickPageThumbs(session.pages);
  } else if (session.activeTool === 'watermark') {
    renderWatermarkView();
  } else {
    updateMergeContent();
    kickMergeThumbs();
  }
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

function updateSidebar() {
  const sidebar = document.getElementById('pdf-sidebar');
  if (sidebar) updateSidebarContent(sidebar);
  // Update mobile tray content
  if (organizeMobileTray) buildMobileTrayContent(trayScroll(organizeMobileTray));
  // Update mobile action button
  if (mobileActionBtn) {
    const active = session.pages.length;
    mobileActionBtn.textContent = 'Export PDF';
    mobileActionBtn.classList.toggle('disabled', active === 0);
    if (active === 0) mobileActionBtn.setAttribute('aria-disabled', 'true');
    else mobileActionBtn.removeAttribute('aria-disabled');
  }
  if (mobileExtractBtn) {
    mobileExtractBtn.textContent = extractBtnText(session.selected.size);
  }
}

const organizeActions: OrganizeActions = {
  ...fileActions,
  remove: (file) => removeFile(file.id),
  restore: resetPages,
  rangeInput: (input) => {
    const text = input.value.trim();
    const parsed = text ? parseSelectionRange(text) : new Set<number>();
    input.classList.toggle('ws-input-error', !parsed);
    if (!parsed) return;
    session.selected = parsed;
    updateSelectionVisuals();
    updateSidebar();
    syncRangeInput(input);
    markDirty('manifest');
  },
  selectAll: () => setSelection(new Set(session.pages.map(p => p.pageId))),
  deselectAll: () => setSelection(new Set()),
  move: (dir, tray) => {
    if (!moveSelection(dir)) return;
    renderOrganizeView();
    if (!tray) document.querySelector<HTMLElement>(`#pdf-sidebar .ws-move-btn[data-dir="${dir}"]`)?.focus();
  },
  extract: () => { void handleExtractClick(); },
  save: () => { void handleSave(); },
};

function setSelection(next: Set<number>): void {
  session.selected = next;
  updateSelectionVisuals();
  updateSidebar();
  syncRangeInput();
  markDirty('manifest');
}

function updateSidebarContent(sidebar: HTMLElement) {
  paint(sidebar, createElement(OrganizePanel, { actions: organizeActions }));
}

function removeFile(fid: number) {
  session.files = session.files.filter(f => f.id !== fid);
  session.lastClickedIdx = -1;
  // onFilesMutated drops the removed file's pages from `pages`, prunes
  // pageIds from `selected`, updates merge/watermark state in lockstep.
  onFilesMutated();
  if (session.files.length === 0) clearThumbnailCache();
  if (session.pages.length === 0) session.organizeInitialized = false;
  withTrayPreserved(renderActiveTool);
  if (session.activeTool === 'organize' && session.pages.length > 0) kickPageThumbs(session.pages);
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

// `selected` stores pageIds (semantic). Helpers translate between idx and
// pageId so the rest of the code keeps thinking in flat positions.
function isOrgSelected(idx: number): boolean {
  return idx >= 0 && idx < session.pages.length && session.selected.has(session.pages[idx].pageId);
}
function selectOrgIdx(idx: number): void {
  if (idx >= 0 && idx < session.pages.length) session.selected.add(session.pages[idx].pageId);
}
function deselectOrgIdx(idx: number): void {
  if (idx >= 0 && idx < session.pages.length) session.selected.delete(session.pages[idx].pageId);
}

function toggleSelection(idx: number, shift: boolean, ctrl = false) {
  // Ctrl/Cmd+Click is an explicit non-contiguous toggle and overrides Shift -
  // matches the Windows/macOS multi-select convention so power users can
  // pick or unpick a single page without disturbing the rest of a Shift range.
  if (shift && !ctrl && session.selected.size > 0) {
    const idxs = selectedOrgIndices();
    let lo = idx, hi = idx;
    for (const i of idxs) { if (i < lo) lo = i; if (i > hi) hi = i; }
    for (let i = lo; i <= hi; i++) selectOrgIdx(i);
  } else {
    if (isOrgSelected(idx)) deselectOrgIdx(idx);
    else selectOrgIdx(idx);
  }
  session.lastClickedIdx = idx;
  updateSelectionVisuals();
  updateSidebar();
  syncRangeInput();
  markDirty('manifest');
}

function updateSelectionVisuals() {
  // Pure DOM sync from `selected` - mutation sites (toggleSelection, Escape
  // clear, range-input parse, select/deselect-all) own markDirty.
  if (!gridEl) return;
  const idxs = selectedOrgIndices();
  const firstSelIdx = idxs[0] ?? -1;
  const lastSelIdx = idxs[idxs.length - 1] ?? -1;
  gridEl.querySelectorAll<HTMLElement>('.ws-page-card').forEach((card) => {
    const i = Number(card.dataset.pageIdx);
    const sel = isOrgSelected(i);
    card.classList.toggle('ws-page-selected', sel);
    card.classList.toggle('ws-first-selected', i === firstSelIdx);
    card.classList.toggle('ws-last-selected', i === lastSelIdx);
    card.setAttribute('aria-pressed', String(sel));
  });
}

function updateMergeSelectionVisuals() {
  // Pure DOM sync from `selectedFiles` - mutation sites own markDirty.
  if (!mergeGridContainer) return;
  mergeGridContainer.querySelectorAll<HTMLElement>('.ws-file-card').forEach((card) => {
    const fid = Number(card.dataset.fileId);
    const sel = !isNaN(fid) && session.selectedFiles.has(fid);
    card.classList.toggle('ws-file-selected', sel);
    card.setAttribute('aria-pressed', String(sel));
  });
}

// ---------------------------------------------------------------------------
// Actions: Save + Extract
// ---------------------------------------------------------------------------

async function handleSave() {
  if (!session.pages.length) return;

  if (session.files.length === 1) {
    void doOrganizeSaveCombined();
    return;
  }

  const splitState = organizeAllowsPerSourceSplit();
  const realPageCount = session.pages.filter(p => p.type !== 'blank').length;
  showExportSplitModal({
    title: `Export ${realPageCount} page${realPageCount !== 1 ? 's' : ''} as`,
    combinedLabel: 'Combined PDF',
    splitLabel: 'One PDF per source file',
    primary: 'combined',
    splitDisabled: splitState.allowed ? undefined : { reason: splitState.reason },
    onCombined: () => void doOrganizeSaveCombined(),
    onSplit: () => void doOrganizeSavePerSource(),
  });
}

async function doOrganizeSaveCombined() {
  await runWithPopup('Saving', 'Packing up your PDF with the latest page order. Hold tight.', 'Save failed. Try with fewer pages or a smaller file.', async (signal) => {
    const r = await organize(session.files, session.pages, signal);
    await setPdfResult([{ bytes: r.bytes, name: r.name }], null);
    return r;
  }, (r) => {
    showPdfSuccessModal(
      'PDF saved! \u{1F389}',
      `<b>${escapeHTML(shortenFileName(r.name, 32))}</b> is ready to download.`,
    );
  });
}

async function doOrganizeSavePerSource() {
  // Outside the closure: a cancellation throws straight past anything declared
  // inside it, taking the finished documents with it.
  const out: { bytes: Uint8Array; name: string }[] = [];
  const zipName = `organized-pdfs-${timestampForFilename()}.zip`;
  await runWithPopup('Saving', 'Packing each source file separately. Hold tight.', 'Save failed. Try with fewer pages or a smaller file.', async (signal) => {
    for (const sf of session.files) {
      const filtered = session.pages.filter(p => p.type === 'source' && p.sourceFileId === sf.id);
      if (filtered.length === 0) continue;
      const r = await organize([sf], filtered, signal);
      out.push({ bytes: r.bytes, name: r.name });
    }
    await setPdfResult(out, out.length > 1 ? zipName : null);
    return out;
  }, (results) => {
    if (results.length > 1) {
      showPdfSuccessModal(
        `${results.length} PDFs saved! \u{1F389}`,
        `Your <b>${results.length}</b> PDFs are zipped up and ready to download.`,
      );
    } else if (results.length === 1) {
      showPdfSuccessModal(
        'PDF saved! \u{1F389}',
        `<b>${escapeHTML(shortenFileName(results[0].name, 32))}</b> is ready to download.`,
      );
    }
  }, 1200, () => offerPartialPdfResult(out, zipName));
}

/**
 * Per-source split is faithful only when each source's pages form a single
 * contiguous block in `pages[]` and there are no blanks. Cross-file mixing or
 * blanks would silently lose content in the per-source output.
 */
function organizeAllowsPerSourceSplit(): { allowed: true } | { allowed: false; reason: string } {
  if (session.pages.some(p => p.type === 'blank')) {
    return { allowed: false, reason: 'Remove blank pages to split per file, or use combined.' };
  }
  const closed = new Set<number>();
  let open: number | null = null;
  for (const p of session.pages) {
    if (p.type === 'blank') continue;
    if (p.sourceFileId !== open) {
      if (open !== null) closed.add(open);
      open = p.sourceFileId;
      if (closed.has(open)) {
        return { allowed: false, reason: 'Group each file\'s pages together to split per file, or use combined.' };
      }
    }
  }
  return { allowed: true };
}

interface ExportSplitOpts {
  title: string;
  combinedLabel: string;
  splitLabel: string;
  primary: 'combined' | 'split';
  splitDisabled?: { reason: string };
  onCombined: () => void;
  onSplit: () => void;
}

function showExportSplitModal(opts: ExportSplitOpts): void {
  const wrap = el('div', { className: 'popup-choices' });

  const closeBtn = el('button', { className: 'close-btn close-btn-lg modal-close-btn', innerHTML: Icons.x(), ariaLabel: 'Close' });
  closeBtn.addEventListener('click', () => hidePopup());
  wrap.appendChild(closeBtn);

  wrap.appendChild(el('p', { className: 'ws-sidebar-count', textContent: opts.title }));

  const combClass = opts.primary === 'combined' ? 'btn-primary' : 'ws-btn';
  const combBtn = el('button', { className: `${combClass} ws-action-btn ws-action-full`, textContent: opts.combinedLabel });
  combBtn.addEventListener('click', () => { hidePopup(); opts.onCombined(); });
  wrap.appendChild(combBtn);

  const splitClass = opts.primary === 'split' ? 'btn-primary' : 'ws-btn';
  const splitBtn = el('button', { className: `${splitClass} ws-action-btn ws-action-full`, textContent: opts.splitLabel });
  if (opts.splitDisabled) {
    splitBtn.classList.add('disabled');
    splitBtn.setAttribute('aria-disabled', 'true');
  } else {
    splitBtn.addEventListener('click', () => { hidePopup(); opts.onSplit(); });
  }
  wrap.appendChild(splitBtn);

  if (opts.splitDisabled) {
    wrap.appendChild(el('p', { className: 'ws-sidebar-hint', textContent: opts.splitDisabled.reason }));
  }

  showPopup(wrap, false, () => hidePopup());
}

async function handleExtractClick() {
  const indices = selectedOrgIndices();
  if (indices.length === 0) return;
  if (indices.length === 1) { doExtract(indices, false); return; }
  showExtractModal(indices);
}


function showExtractModal(indices: number[]) {
  const count = indices.length;
  const wrap = el('div', { className: 'popup-choices' });

  const closeBtn = el('button', { className: 'close-btn close-btn-lg modal-close-btn', innerHTML: Icons.x(), ariaLabel: 'Close' });
  closeBtn.addEventListener('click', () => hidePopup());
  wrap.appendChild(closeBtn);

  wrap.appendChild(el('p', { className: 'ws-sidebar-count', textContent: `Extract ${count} page${count !== 1 ? 's' : ''} as` }));

  const combBtn = el('button', { className: 'btn-primary ws-action-btn ws-action-full', textContent: 'Combined PDF' });
  combBtn.addEventListener('click', () => { hidePopup(); doExtract(indices, true); });
  wrap.appendChild(combBtn);

  const sepBtn = el('button', { className: 'ws-btn ws-action-btn ws-action-full', textContent: 'One file per page' });
  sepBtn.addEventListener('click', () => { hidePopup(); doExtract(indices, false); });
  wrap.appendChild(sepBtn);

  showPopup(wrap, false, () => hidePopup());
}

// See src/tools/cancellation.ts - the groupAsOne branch below builds its
// output PDF inline rather than delegating to extract(), so it checkpoints
// directly at the same cadence extract()'s own loop uses.
const EXTRACT_CHECKPOINT_INTERVAL = 10;

async function doExtract(indices: number[], groupAsOne: boolean) {
  const sorted = indices
    .filter(i => session.pages[i] && (session.pages[i].type === 'blank' || session.files.some(f => f.id === session.pages[i].sourceFileId)))
    .sort((a, b) => a - b);
  if (session.files.length === 0 || sorted.length === 0) return;
  // Blank pages have no source file to split by, so a blank-only selection
  // can only come out as one combined document, and one file per page skips
  // them - count what is actually produced.
  if (sorted.every(i => session.pages[i].type === 'blank')) groupAsOne = true;
  const extractCount = groupAsOne ? sorted.length : sorted.filter(i => session.pages[i].type !== 'blank').length;
  // Only the per-source branch below builds its output incrementally; the
  // combined branch produces one document and has no partial state to keep.
  const allResults: { name: string; bytes: Uint8Array }[] = [];
  const zipName = `extracted-pages-${timestampForFilename()}.zip`;
  await runWithPopup('Extracting', 'Pulling the selected pages into a new file. Almost there.', 'Extract failed. The PDF might be damaged. Try re-exporting it from the source app.',
    async (signal) => {
      const byFile = new Map<number, { pageNums: number[]; rotations: number[] }>();
      for (const idx of sorted) {
        const page = session.pages[idx];
        if (page.type === 'blank') continue;
        const entry = byFile.get(page.sourceFileId) ?? { pageNums: [], rotations: [] };
        entry.pageNums.push(page.sourcePageNum);
        entry.rotations.push(page.rotation);
        byFile.set(page.sourceFileId, entry);
      }

      const firstName = session.files[0].name.replace(/\.pdf$/i, '');

      if (groupAsOne) {
        const output = await PDFDocument.create();
        const loadedSources = new Map<number, Awaited<ReturnType<typeof PDFDocument.load>>>();
        for (let i = 0; i < sorted.length; i++) {
          if (i % EXTRACT_CHECKPOINT_INTERVAL === 0) await checkpoint(signal);
          const page = session.pages[sorted[i]];
          if (page.type === 'blank') {
            const size = page.blankPageSize ?? { width: 595.28, height: 841.89 };
            const blank = output.addPage([size.width, size.height]);
            if (page.rotation) blank.setRotation(degrees(page.rotation));
            continue;
          }
          if (!loadedSources.has(page.sourceFileId)) {
            const sf = session.files.find(f => f.id === page.sourceFileId)!;
            // Guarded loader, not the raw one. Ignoring encryption suppresses
            // the throw but leaves the content streams encrypted, so copyPages
            // lands pages of the right size with nothing on them - a plausible
            // file, reported as a success. The per-source branch below already
            // gets this right via `extract()`; this branch was the one place in
            // the editor still loading an about-to-be-edited PDF unguarded.
            // Guarded at the source level by src/tools/pdfSource.test.ts.
            loadedSources.set(page.sourceFileId, await loadEditablePdf(sf.bytes, sf.name));
          }
          const source = loadedSources.get(page.sourceFileId)!;
          const [copied] = await output.copyPages(source, [page.sourcePageNum - 1]);
          // Same as Export (src/tools/pdfOrganize.ts): Organize's rotation
          // adds to the page's own.
          if (page.rotation) copied.setRotation(degrees((copied.getRotation().angle + page.rotation) % 360));
          output.addPage(copied);
        }
        const outputBytes = new Uint8Array(await output.save());
        const suffix = extractCount === session.pages.length ? '' : '_extracted';
        const name = `${firstName}${suffix}.pdf`;
        return await setPdfResult([{ bytes: outputBytes, name }], null);
      } else {
        for (const [fid, { pageNums, rotations }] of byFile) {
          const sf = session.files.find(f => f.id === fid)!;
          const baseName = sf.name.replace(/\.pdf$/i, '');
          const results = await extract(sf.bytes, pageNums, baseName, false, signal, rotations);
          allResults.push(...results);
        }
        await setPdfResult(allResults, allResults.length > 1 ? zipName : null);
        return allResults;
      }
    },
    () => {
      const pageWord = extractCount === 1 ? 'page' : 'pages';
      showPdfSuccessModal(
        'Pages extracted! \u{1F389}',
        `${extractCount} ${pageWord} extracted, ready to download.`,
      );
    },
    1000,
    () => offerPartialPdfResult(allResults, zipName),
  );
}

// ---------------------------------------------------------------------------
// Delete + Blank page insert
// ---------------------------------------------------------------------------

function deletePage(idx: number) {
  pushHistory();
  const page = session.pages[idx];
  const fid = page.sourceFileId;

  session.pages.splice(idx, 1);

  session.selected.delete(page.pageId);
  if (session.lastClickedIdx === idx) session.lastClickedIdx = -1;
  else if (session.lastClickedIdx > idx) session.lastClickedIdx--;

  // If file has no more pages, remove it
  if (page.type === 'source' && !session.pages.some(p => p.sourceFileId === fid)) {
    session.files = session.files.filter(f => f.id !== fid);
    onFilesMutated({ keepHistory: true });
  }

  if (session.pages.length === 0) {
    session.files = [];
    session.selected.clear();
    clearThumbnailCache();
  }

  // Full re-render to update all badges with new positions
  renderOrganizeView();
}

async function getAdjacentPageSize(insertIdx: number): Promise<{ width: number; height: number }> {
  const nearby = session.pages[insertIdx] ?? session.pages[insertIdx - 1];
  if (nearby && nearby.type === 'source') {
    const sf = session.files.find(f => f.id === nearby.sourceFileId);
    if (sf) {
      try {
        const pdf = await PDFDocument.load(sf.bytes, { ignoreEncryption: true });
        const page = pdf.getPage(nearby.sourcePageNum - 1);
        const { width, height } = page.getSize();
        return { width, height };
      } catch { /* fall through */ }
    }
  }
  return { width: 595.28, height: 841.89 };
}

function deleteSelected() {
  if (!session.selected.size) return;
  pushHistory();
  session.pages = session.pages.filter(p => !session.selected.has(p.pageId));
  const remainingFileIds = new Set(session.pages.filter(p => p.type === 'source').map(p => p.sourceFileId));
  session.files = session.files.filter(f => remainingFileIds.has(f.id));
  session.selected.clear();
  session.lastClickedIdx = -1;
  // onFilesMutated reconciles knownFileIds / watermark / merge state against
  // the freshly-trimmed `files` (surgical pages update is a no-op since the
  // removed pages are already gone, but it keeps wmSelected and knownFileIds
  // in lockstep). It also drops blanks left with no document, so the empty
  // check comes after it.
  onFilesMutated({ keepHistory: true });
  if (session.pages.length === 0) {
    session.files = [];
    clearThumbnailCache();
  }
  renderOrganizeView();
}

function insertBlankPage(clickedIdx: number) {
  // Sizing the blank re-parses the neighbouring source PDF, so the pages can
  // move (another insert, a delete) or be swapped out (Clear, Replace all)
  // before it lands. Anchor on the page the blank goes in front of, not on
  // the index.
  // By pageId, not object identity: undo/redo swap in copies of every page.
  const anchorId = session.pages[clickedIdx]?.pageId;
  const gen = renderGeneration;
  getAdjacentPageSize(clickedIdx).then(size => {
    if (gen !== renderGeneration) return;
    // Every document left while the size was read: a blank on its own would
    // bring back the "0 files" grid of blanks.
    if (!session.pages.some(p => p.type === 'source')) return;
    const found = anchorId === undefined ? -1 : session.pages.findIndex(p => p.pageId === anchorId);
    const atIdx = found >= 0 ? found : Math.min(clickedIdx, session.pages.length);
    pushHistory();
    const blank: PageEntry = {
      type: 'blank', sourceFileId: -1, sourcePageNum: 0,
      thumbnail: null, rotation: 0,
      blankPageSize: size,
      originalPos: atIdx + 1,
      pageId: getNextPageId(),
    };
    // Selection follows pageIds, so an insertion at any index leaves all
    // existing selections valid. Only the shift-click anchor needs adjusting.
    if (session.lastClickedIdx >= atIdx) session.lastClickedIdx++;

    session.pages.splice(atIdx, 0, blank);
    renderOrganizeView();
    kickPageThumbs(session.pages);
  });
}

function createInsertBtn(atIdx: number): HTMLElement {
  const btn = el('button', { className: 'ws-page-insert', innerHTML: Icons.plus(), ariaLabel: 'Insert blank page' });
  btn.dataset.insertAt = String(atIdx);
  return btn;
}

// ---------------------------------------------------------------------------
// Mobile toolbar + tray
// ---------------------------------------------------------------------------

const MORE_SVG  = Icons.moreVertical(18);
const COLLAPSE_SVG = Icons.chevronDown(18);

/**
 * Set while a tool re-render is replacing a tray the user had open, so the
 * rebuilt one comes back open. See `withTrayPreserved`.
 */
let restoreTrayOpen = false;
/**
 * Set by `wireTrayToggle` when it builds a replacement for a tray that was
 * open. Deferred rather than opened on the spot because the tray is wired
 * before it is appended to the body, and focusing a detached node does
 * nothing - which is how the reopened sheet ended up open but with focus
 * still stranded on `<body>`.
 */
let pendingTrayOpen: (() => void) | null = null;

/**
 * Read and clear `pendingTrayOpen` in one step.
 *
 * Also the only way to read it without fighting the compiler: assigning `null`
 * to a module-level `let` narrows it to `null` for the rest of the block, and
 * the intervening `rerender()` - which is what actually sets it, several
 * frames deep - does not widen that back. Reading it from a function whose
 * body never assigns before the read keeps the declared union.
 */
function takePendingTrayOpen(): (() => void) | null {
  const fn = pendingTrayOpen;
  pendingTrayOpen = null;
  return fn;
}

/**
 * Run a re-render that destroys and rebuilds the mobile tray, and put the user
 * back where they were.
 *
 * `cleanup()` deletes the body-appended toolbar, tray and overlay, so anything
 * routed through `renderActiveTool()` closes the sheet. That is right when the
 * user is switching tools and wrong when they are editing the list inside it:
 * removing three files on Organize or Watermark meant reopening the tray three
 * times, and the page jumped to the top on the way. Merge never had the
 * problem because it repaints its sidebar in place.
 */
function withTrayPreserved(rerender: () => void): void {
  const openTray = document.querySelector<HTMLElement>('.ws-tray.ws-tray-open');
  const scrollTop = openTray ? trayScroll(openTray).scrollTop : 0;
  const pageScroll = window.scrollY;
  restoreTrayOpen = !!openTray;
  takePendingTrayOpen();
  try {
    rerender();
  } finally {
    restoreTrayOpen = false;
  }
  const reopen = takePendingTrayOpen();
  if (!reopen) return;

  // Open first, then restore the offsets: opening moves focus, and focusing a
  // control at the top of the sheet would otherwise scroll the tray back up.
  reopen();
  const rebuilt = document.querySelector<HTMLElement>('.ws-tray');
  if (rebuilt) trayScroll(rebuilt).scrollTop = scrollTop;
  // Removing files shortens the grid, which can clamp the page scroll to 0
  // behind the sheet. Restore it so dismissing the tray does not reveal a
  // different part of the document than the one it was opened over.
  window.scrollTo({ top: pageScroll });
}

function wireTrayToggle(tray: HTMLElement, overlay: HTMLElement, iconBtn: HTMLElement) {
  // Tray is a non-modal dialog: gives it semantics + ESC + focus return.
  // We do NOT set aria-modal=true because we don't trap focus - claiming
  // modal without a trap mis-states behavior to AT.
  tray.setAttribute('role', 'dialog');
  tray.setAttribute('aria-label', 'Options');
  tray.tabIndex = -1;
  iconBtn.setAttribute('aria-expanded', 'false');

  let onKeyDown: ((e: KeyboardEvent) => void) | null = null;

  const setOpen = (open: boolean) => {
    tray.classList.toggle('ws-tray-open', open);
    overlay.classList.toggle('ws-tray-open', open);
    iconBtn.innerHTML = open ? COLLAPSE_SVG : MORE_SVG;
    iconBtn.setAttribute('aria-label', open ? 'Hide options' : 'More options');
    iconBtn.setAttribute('aria-expanded', String(open));
    updateScrollLock();
    if (open) {
      // Move focus into the tray. Prefer the first focusable; fall back to
      // the tray container itself.
      const first = tray.querySelector<HTMLElement>(
        'button, [href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      (first ?? tray).focus();
      onKeyDown = (e) => {
        // `cleanup()` deletes the tray without going through setOpen, so this
        // listener outlives the sheet it belongs to. Left unguarded it would
        // accumulate one stale Escape handler per rebuild - and now that a
        // removal rebuilds an *open* tray, that is once per file removed - each
        // one still calling setOpen(false) on a detached node. Unregister on
        // the first keystroke after the tray is gone.
        if (!tray.isConnected) {
          document.removeEventListener('keydown', onKeyDown!);
          onKeyDown = null;
          return;
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
        }
      };
      document.addEventListener('keydown', onKeyDown);
    } else {
      if (onKeyDown) { document.removeEventListener('keydown', onKeyDown); onKeyDown = null; }
      // Return focus to the trigger so keyboard users don't get stranded.
      iconBtn.focus();
    }
  };
  iconBtn.addEventListener('click', () => setOpen(!tray.classList.contains('ws-tray-open')));
  overlay.addEventListener('click', () => setOpen(false));

  // This tray replaces one the user had open, so it opens with it - handed
  // back to `withTrayPreserved` to run once the tray is in the document. Going
  // through setOpen rather than the class alone keeps the icon, aria-expanded,
  // the Escape handler, the scroll lock and focus in step; focus lands on the
  // first control in the sheet instead of on <body>, where the destroyed × row
  // used to strand it.
  if (restoreTrayOpen) pendingTrayOpen = () => setOpen(true);
}

function appendMobileToolbar(_gridCard: HTMLElement) {
  const toolbar = el('div', { className: 'ws-toolbar ws-toolbar--organize' });

  // Top row: Extract n pages + triple-dot
  const topRow = el('div', { className: 'ws-toolbar-row' });

  const mobileExtract = el('button', { className: 'btn-secondary toolbar-primary ws-toolbar-extract', textContent: extractBtnText(session.selected.size) });
  mobileExtract.addEventListener('click', handleExtractClick);
  mobileExtractBtn = mobileExtract;

  const iconBtn = el('button', { className: 'icon-btn ws-toolbar-icon', ariaLabel: 'More options' });
  iconBtn.innerHTML = MORE_SVG;

  topRow.appendChild(mobileExtract);
  topRow.appendChild(iconBtn);
  toolbar.appendChild(topRow);

  // Export PDF (full width, primary)
  const actionBtn = el('button', { className: 'btn-primary toolbar-primary ws-toolbar-export', textContent: 'Export PDF' });
  actionBtn.addEventListener('click', handleSave);
  toolbar.appendChild(actionBtn);
  document.body.appendChild(toolbar);
  mobileActionBtn = actionBtn;

  // Tray
  const tray = el('div', { className: 'ws-tray' });
  const scroll = el('div', { className: 'ws-tray-scroll' });
  tray.appendChild(scroll);
  organizeMobileTray = tray;
  buildMobileTrayContent(scroll);
  const overlay = el('div', { className: 'ws-tray-overlay' });

  wireTrayToggle(tray, overlay, iconBtn);

  document.body.appendChild(overlay);
  document.body.appendChild(tray);
}

function buildMobileTrayContent(tray: HTMLElement) {
  paint(tray, createElement(OrganizePanel, { actions: organizeActions, tray: true }));
}

// ---------------------------------------------------------------------------
// Page card
// ---------------------------------------------------------------------------

function getPageBadgeText(page: PageEntry): string {
  if (page.type === 'blank') return 'Blank';
  if (session.files.length <= 1) return String(page.sourcePageNum);
  const fileIdx = session.files.findIndex(f => f.id === page.sourceFileId);
  const letter = String.fromCharCode(65 + (fileIdx % 26));
  return `${letter}${page.sourcePageNum}`;
}

function createPageCard(page: PageEntry, idx: number): HTMLElement {
  const card = el('div', {
    className: 'ws-page-card',
    dataset: { pageIdx: String(idx) },
  });
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-pressed', isOrgSelected(idx) ? 'true' : 'false');
  card.setAttribute('aria-label', page.type === 'blank' ? `Blank page ${idx + 1}` : `Page ${idx + 1} of ${session.pages.length}`);
  card.addEventListener('contextmenu', (e) => e.preventDefault());

  const isBlank = page.type === 'blank';
  const thumb = el('div', { className: `ws-page-thumb${page.thumbnail || isBlank ? '' : ' ws-skeleton'}` });
  const imgSrc = isBlank ? mockBlankPageThumb() : page.thumbnail;
  if (imgSrc) {
    setThumb(thumb, imgSrc, {
      alt: isBlank ? 'Blank page' : `Page ${page.sourcePageNum}`,
      rotation: page.rotation,
    });
  }
  card.appendChild(thumb);

  const checkBadge = el('span', { className: 'ws-page-check floating-card-surface', innerHTML: Icons.check('0.75rem'), ariaHidden: 'true' });
  card.appendChild(checkBadge);

  const badgeText = getPageBadgeText(page);
  const badge = el('span', { className: 'ws-page-badge floating-card-surface', innerHTML: page.rotation ? `${badgeText} ${Icons.rotateCw()}` : badgeText });
  card.appendChild(badge);

  const plusBefore = el('button', { className: 'ws-page-plus ws-page-plus-before', innerHTML: Icons.plus(), ariaLabel: 'Insert blank page before selection' });
  plusBefore.addEventListener('click', (e) => {
    e.stopPropagation();
    const sorted = selectedOrgIndices();
    if (sorted.length) insertBlankPage(sorted[0]);
  });
  card.appendChild(plusBefore);

  const plusAfter = el('button', { className: 'ws-page-plus ws-page-plus-after', innerHTML: Icons.plus(), ariaLabel: 'Insert blank page after selection' });
  plusAfter.addEventListener('click', (e) => {
    e.stopPropagation();
    const sorted = selectedOrgIndices();
    if (sorted.length) insertBlankPage(sorted[sorted.length - 1] + 1);
  });
  card.appendChild(plusAfter);

  const delBtn = el('button', { className: 'icon-btn ws-hover-reveal ws-page-delete floating-card-surface', innerHTML: Icons.x(), ariaLabel: 'Delete' });
  delBtn.addEventListener('click', (e) => { e.stopPropagation(); deletePage(idx); });
  card.appendChild(delBtn);

  let visualAngle = page.rotation || 0;
  const rotBtn = el('button', { className: 'icon-btn ws-hover-reveal ws-page-rotate floating-card-surface', innerHTML: Icons.rotateCw(), ariaLabel: 'Rotate' });
  rotBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    pushHistory();
    page.rotation = ((page.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    visualAngle += 90;
    const img = card.querySelector('.ws-page-thumb img') as HTMLImageElement | null;
    if (img) img.style.transform = `rotate(${visualAngle}deg)`;
    badge.innerHTML = page.rotation ? `${getPageBadgeText(page)} ${Icons.rotateCw()}` : getPageBadgeText(page);
    updateSidebar();
  });
  card.appendChild(rotBtn);

  return card;
}

// ---------------------------------------------------------------------------
// Thumbnail rendering
// ---------------------------------------------------------------------------

function kickPageThumbs(p: PageEntry[]) {
  if (!initialized) return;
  for (let i = 0; i < Math.min(EAGER_LIMIT, p.length); i++) queuePageThumb(p, i);
}

function queuePageThumb(p: PageEntry[], idx: number) {
  const entry = p[idx];
  if (!entry || entry.thumbnail || entry.type === 'blank') return;
  const sf = session.files.find(f => f.id === entry.sourceFileId);
  if (!sf) return;
  const gen = renderGeneration;
  queueRender(sf.bytes, entry.sourcePageNum, (url) => {
    // Restore, Clear and Replace all bump renderGeneration. Drop late
    // callbacks - pasting an old document's thumbnail into the new one's
    // card would scramble the grid.
    if (gen !== renderGeneration) return;
    // Find the page by pageId, not `p[idx]`: a reorder, delete or insert
    // while the render was queued moves pages, and undo/redo replace them
    // with copies.
    entry.thumbnail = url;
    const at = session.pages.findIndex(pg => pg.pageId === entry.pageId);
    if (at < 0) return;
    session.pages[at].thumbnail ??= url;
    if (!toolContent) return;
    const card = toolContent.querySelector(`[data-page-idx="${at}"] .ws-page-thumb`);
    if (card) setThumb(card, url, { alt: `Page ${entry.sourcePageNum}`, rotation: entry.rotation });
  });
}

function setupThumbnailObserver(container: HTMLElement, p: PageEntry[]) {
  thumbnailObserver?.disconnect();
  thumbnailObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        const idx = Number((entry.target as HTMLElement).dataset.pageIdx);
        if (!isNaN(idx) && !p[idx]?.thumbnail) queuePageThumb(p, idx);
        thumbnailObserver!.unobserve(entry.target);
      }
    }
  }, { root: container });
  container.querySelectorAll<HTMLElement>('.ws-page-card').forEach((card, i) => {
    if (i >= EAGER_LIMIT && !p[i]?.thumbnail) thumbnailObserver!.observe(card);
  });
}

/**
 * Thin async wrapper around renderPageThumbnail. The internal queue inside
 * pdfThumbnails.ts already serialises calls; this just handles errors and the
 * empty-result fallback so call sites stay tidy.
 */
async function queueRender(bytes: Uint8Array, page: number, cb: (url: string) => void, maxWidth?: number) {
  try {
    const url = await renderPageThumbnail(bytes, page, maxWidth);
    cb(url || mockPageThumb());
  } catch (e) {
    console.warn('[pdfThumbnails] page', page, e);
    cb(mockPageThumb());
  }
}

// Both the sidebar's and the tray's field mirror the selection; `typing` keeps its text.
function syncRangeInput(typing?: HTMLInputElement) {
  const text = selectedToRangeString();
  document.querySelectorAll<HTMLInputElement>('.ws-org-range-input').forEach(input => {
    if (input === typing) return;
    input.value = text;
    input.classList.remove('ws-input-error');
  });
}

// The field shows positions in the current order; `selected` holds pageIds.
function selectedToRangeString(): string {
  return setToRangeString(new Set(selectedOrgIndices()), session.pages.length);
}

function parseSelectionRange(text: string): Set<number> | null {
  const oneIndexed = parsePageRange(text, session.pages.length);
  if (!oneIndexed) return null;
  const pageIds = new Set<number>();
  for (const n of oneIndexed) pageIds.add(session.pages[n - 1].pageId);
  return pageIds;
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

/**
 * Run a PDF edit (merge/organize/watermark/extract) behind a progress popup.
 * The popup carries a Cancel control and Escape wired to the same
 * AbortController `fn` receives, so a long edit can always be backed out of.
 * A cancellation (`PdfEditCancelled`) is a neutral outcome, not an error - it
 * never reaches `showError`/`appendSupportContact`.
 */
async function runWithPopup<T>(
  verb: string,
  subtext: string,
  fallback: string,
  fn: (signal: AbortSignal) => Promise<T>,
  onSuccess?: (result: T) => void,
  minMs: number = 1200,
  /**
   * Called instead of a silent close when the user cancels, for the jobs that
   * build their output one file at a time. Those loops finish whole documents
   * before they are stopped, and dropping them meant Cancel could only ever be
   * paid for by redoing the files that had already succeeded. The Converter
   * has offered its finished files back since it grew a Stop button; this is
   * the same courtesy. Jobs that produce a single file have no partial state
   * and pass nothing.
   */
  onCancelled?: () => void,
): Promise<void> {
  const controller = new AbortController();
  const wrap = el('div', { className: 'ws-processing' });
  wrap.appendChild(el('h2', { textContent: `${verb}...` }));
  wrap.appendChild(el('div', { className: 'ws-spinner' }));
  wrap.appendChild(el('p', { textContent: subtext }));
  const actions = el('div', { className: 'popup-actions-footer' });
  // "Stop", not "Cancel": this abandons work already running, and the app says
  // stop everywhere else it offers that (see modeCopy in cancellation.ts).
  actions.appendChild(createPopupButton('Stop', 'btn-secondary', () => controller.abort()));
  wrap.appendChild(actions);
  showPopup(wrap, true, () => controller.abort());
  const startTime = performance.now();
  try {
    const result = await fn(controller.signal);
    await ensureMinDuration(startTime, minMs);
    if (onSuccess) onSuccess(result);
    else hidePopup();
  } catch (e: any) {
    if (e instanceof PdfEditCancelled) {
      hidePopup();
      onCancelled?.();
      return;
    }
    console.error(`[pdfWorkspace] ${verb.toLowerCase()} failed:`, e);
    hidePopup();
    const info = toUserErrorInfo(e);
    const message = info.message || fallback;
    showError(appendSupportContact(message, FEEDBACK_CONTACT_TEXT));
  }
}

/**
 * Offer the documents a cancelled job had already finished.
 *
 * Deliberately does not run the optional compression pass. The user pressed
 * Stop; spending seconds of Ghostscript on the way out is the opposite of what
 * was asked, and Original quality is what a cancelled save should hand back.
 *
 * Silent when nothing finished - `runWithPopup` has already closed the popup,
 * and a modal that says "0 files were saved" is worse than the editor simply
 * reappearing with everything intact.
 */
function offerPartialPdfResult(done: { bytes: Uint8Array; name: string }[], zipName: string | null) {
  if (done.length === 0) return;
  lastPdfResult = done;
  lastPdfZipName = done.length > 1 ? zipName : null;
  lastPdfCompression = null;

  const h2 = el('h2', { textContent: 'Stopped' });
  const p = el('p', {});
  p.innerHTML = done.length === 1
    ? `<b>${escapeHTML(shortenFileName(done[0].name, 32))}</b> was finished before you stopped, and is ready to download.`
    : `<b>${done.length}</b> files were finished before you stopped, and are ready to download.`;

  const actions = el('div', { className: 'popup-actions-footer' });
  actions.appendChild(createPopupButton(
    done.length > 1 ? `Download ${done.length} files (.zip)` : 'Download',
    'btn-primary',
    redownloadLastPdfResult,
  ));
  actions.appendChild(createPopupButton('Done', 'btn-secondary', hidePopup));
  replacePopup([h2, p, actions]);
}

function redownloadLastPdfResult(): Promise<unknown> | void {
  if (lastPdfResult.length === 0) return;
  if (lastPdfResult.length === 1) downloadFile(lastPdfResult[0].bytes, lastPdfResult[0].name);
  // Returned so the button's repeat-click guard (createPopupButton) holds
  // until the ZIP is built. `downloadAsZip` reports its own failures and
  // never rejects.
  else return downloadAsZip(lastPdfResult, lastPdfZipName!);
}

function showPdfSuccessModal(title: string, resultHTML: string) {
  const h2 = el('h2', { textContent: title });
  const frogDiv = createDancingFrog();
  const p = el('p', {});
  // Added here rather than at the eleven call sites: every tool routes its
  // result through `setPdfResult` and its modal through here, which is the
  // whole reason both funnels exist.
  p.innerHTML = resultHTML + compressionNote();

  const actions = el('div', { className: 'popup-actions-footer' });
  // Names the result rather than the gesture, matching the Converter and the
  // Compress card. "Download again" claimed a download had already happened.
  const dlLabel = lastPdfResult.length > 1
    ? `Download ${lastPdfResult.length} files (.zip)`
    : 'Download';
  actions.appendChild(createPopupButton(dlLabel, 'btn-primary', redownloadLastPdfResult));
  actions.appendChild(createPopupButton('Done', 'btn-secondary', hidePopup));

  replacePopup([h2, frogDiv, p, actions]);

  celebrateOnPopup(ui.popupBox);
  // Deliberately no automatic download - see the note in `actions.ts`. The
  // edit is finished and the file is held; the button is what sends it.
}

let errorTimeout: ReturnType<typeof setTimeout> | null = null;

function showError(msg: string) {
  errorEl.textContent = msg;
  errorEl.style.display = '';
  if (errorTimeout) clearTimeout(errorTimeout);
  errorTimeout = setTimeout(() => hideError(), 5000);
}

function hideError() { errorEl.style.display = 'none'; errorEl.textContent = ''; }

// Exposed for unit tests, do not use in production code.
export const __testing = {
  reset() {
    session.files = [];
    session.pages = [];
    session.selected = new Set();
    session.lastClickedIdx = -1;
    clearHistory();
    session.wmSettings = { ...WM_DEFAULTS };
    session.wmFlatPages = [];
    session.wmSelected = new Set();
    session.knownFileIds = new Set();
    wmDisposeBitmaps();
    wmTextEncodeFont = null;
    lastPdfCompression = null;
    if (wmRafId !== null) { cancelAnimationFrame(wmRafId); wmRafId = null; }
  },
  seed(seedPages: PageEntry[], seedFiles: SourceFile[] = [], seedSelected: number[] = []) {
    session.pages = seedPages;
    session.files = seedFiles;
    // seedSelected is interpreted as positional indices (legacy test API);
    // translate to pageIds against the freshly seeded pages.
    const sel = new Set<number>();
    for (const i of seedSelected) {
      if (i >= 0 && i < session.pages.length) sel.add(session.pages[i].pageId);
    }
    session.selected = sel;
    session.knownFileIds = new Set(session.files.map(f => f.id));
    session.organizeInitialized = session.pages.length > 0;
    session.lastClickedIdx = -1;
    clearHistory();
  },
  compressionNote,
  offerPartialPdfResult,
  cleanup,
  getPages: () => session.pages,
  getFiles: () => session.files,
  getSelected: () => session.selected,
  getHistoryLength: () => history.length,
  deleteSelected,
  deletePage,
  insertBlankPage,
  resetAll,
  selectedOrgIndices,
  undo,
  pushHistory,
  parseSelectionRange,
  selectedToRangeString,
  handleKeydown(e: KeyboardEvent) {
    // Simulate: organize tool active, initialized already set by caller
    handleGlobalKeydown(e);
  },
  setActiveTool(t: 'merge' | 'organize' | 'watermark') { session.activeTool = t; },
  setInitialized(v: boolean) { initialized = v; },
  // Watermark seams
  setWmSettings(partial: Partial<WmSettings>) { session.wmSettings = { ...session.wmSettings, ...partial }; },
  getWmSettings: () => session.wmSettings,
  triggerWmFilesMutated() { onFilesMutated(); },
  triggerFilesReordered() { onFilesReordered(); },
  setFiles(fs: SourceFile[]) { session.files = fs; },
  getWmFlatPages: () => session.wmFlatPages,
  wmBadgeText: (idx: number) => wmBadgeText(idx),
  /** Flat-index view of the underlying semantic selection, for legacy tests. */
  getWmSelected: (): Set<number> => {
    const idxs = new Set<number>();
    session.wmFlatPages.forEach((e, i) => { if (session.wmSelected.has(wmKey(e))) idxs.add(i); });
    return idxs;
  },
  getWmSelectedKeys: () => session.wmSelected,
  setWmSelected: (s: Iterable<string | number>) => {
    // Accept either semantic keys or legacy positional flat indices so existing
    // tests don't need rewriting; numbers are translated via the current
    // wmFlatPages array.
    const next = new Set<string>();
    for (const v of s) {
      if (typeof v === 'string') next.add(v);
      else if (v >= 0 && v < session.wmFlatPages.length) next.add(wmKey(session.wmFlatPages[v]));
    }
    session.wmSelected = next;
  },
  getWmKnownFileIds: () => session.knownFileIds,
  setWmKnownFileIds: (ids: Iterable<number>) => { session.knownFileIds = new Set(ids); },
  wmSelectedToRangeString: () => wmSelectedToRangeString(),
  organizeAllowsPerSourceSplit: () => organizeAllowsPerSourceSplit(),
  wmEffectivePagesFor: (sourceFile: SourceFile) => wmEffectivePagesFor(sourceFile),
  wmDownloadDisabled: () => wmDownloadDisabled(),
  wmDownloadLabel: () => wmDownloadLabel(),
  hasWmBaseBitmap: (idx: number) => {
    const e = session.wmFlatPages[idx];
    return e ? wmBaseBitmaps.has(`${e.fileId}:${e.pageNum}`) : false;
  },
  renderWmCardForTest: (idx: number) => wmRenderCard(idx, wmBuildFrame()),
  /**
   * Scaffold the DOM and module state for a tab, then render. Returns the
   * `#pdf-tool-content` container so tests can query rendered nodes.
   */
  setupForTest(tab: 'merge' | 'organize' | 'watermark', sfs: SourceFile[]): HTMLElement {
    document.querySelectorAll('.ws-toolbar, .ws-tray, .ws-tray-overlay').forEach(e => e.remove());
    let tc = document.getElementById('pdf-tool-content');
    if (!tc) {
      tc = document.createElement('div');
      tc.id = 'pdf-tool-content';
      document.body.appendChild(tc);
    }
    let fi = document.getElementById('workspace-file-input') as HTMLInputElement | null;
    if (!fi) {
      fi = document.createElement('input');
      fi.type = 'file';
      fi.id = 'workspace-file-input';
      document.body.appendChild(fi);
    }
    let er = document.getElementById('workspace-error');
    if (!er) {
      er = document.createElement('div');
      er.id = 'workspace-error';
      document.body.appendChild(er);
    }
    toolContent = tc;
    fileInput = fi;
    errorEl = er;
    initialized = true;
    session.activeTool = tab;
    session.files = sfs;
    session.pages = [];
    session.selected = new Set();
    session.selectedFiles = new Set();
    session.lastClickedIdx = -1;
    clearHistory();
    session.organizeInitialized = false;
    session.wmFlatPages = [];
    session.wmSelected = new Set();
    session.knownFileIds = new Set();
    wmDisposeBitmaps();
    if (tab === 'organize') {
      let pos = 0;
      for (const sf of sfs) {
        for (let p = 1; p <= sf.pageCount; p++) {
          session.pages.push({ type: 'source', sourceFileId: sf.id, sourcePageNum: p, thumbnail: null, rotation: 0, originalPos: ++pos, pageId: getNextPageId() });
        }
      }
      session.organizeInitialized = session.pages.length > 0;
      session.knownFileIds = new Set(sfs.map(f => f.id));
    }
    renderActiveTool();
    return tc;
  },
};

function el(tag: string, props: Record<string, any> = {}): HTMLElement {
  const elem = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (key === 'dataset') Object.assign(elem.dataset, val);
    else if (key === 'className') elem.className = val;
    else if (key === 'textContent') elem.textContent = val;
    else if (key === 'innerHTML') elem.innerHTML = val;
    else if (key === 'role') elem.setAttribute('role', String(val));
    else if (/^aria[A-Z]/.test(key)) {
      // ariaLabel → aria-label, ariaLabelledBy → aria-labelledby (no internal
      // hyphens - ARIA attribute names are one lowercase token after `aria-`).
      // setAttribute is the spec-compliant path; ARIAMixin IDL reflection is
      // patchy in older Firefox/Safari and jsdom. Use the attribute directly.
      elem.setAttribute('aria-' + key.slice(4).toLowerCase(), String(val));
    }
    else if (key.startsWith('aria-')) elem.setAttribute(key, String(val));
    else (elem as any)[key] = val;
  }
  return elem;
}

function setThumb(
  host: Element,
  src: string,
  opts?: { alt?: string; rotation?: number }
): void {
  host.classList.remove('ws-skeleton');
  host.replaceChildren();
  const img = document.createElement('img');
  img.src = src;
  img.alt = opts?.alt ?? '';
  img.draggable = false;
  if (opts?.rotation) img.style.transform = `rotate(${opts.rotation}deg)`;
  host.appendChild(img);
}
