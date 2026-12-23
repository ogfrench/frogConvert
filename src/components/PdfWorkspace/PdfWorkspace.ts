import './PdfWorkspace.css';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { PDFDocument, degrees } from 'pdf-lib';
import { loadEditablePdf } from '../../tools/pdfSource.ts';
import type { PageEntry, SourceFile } from '../../tools/types.ts';
import { getNextFileId, bumpNextFileId, getNextPageId, bumpNextPageId } from '../../tools/types.ts';
import { createPersistor } from '../persistence/createPersistor.ts';
import { clearSession, type StoredSession, type PdfWorkspacePayload } from '../persistence/sessionStore.ts';
import { merge } from '../../tools/pdfMerge.ts';
import { extract } from '../../tools/pdfExtract.ts';
import { organize } from '../../tools/pdfOrganize.ts';
import { PdfEditCancelled, checkpoint } from '../../tools/cancellation.ts';
import { watermark, hexToRgb, type PdfWatermarkOptions } from '../../tools/pdfWatermark.ts';
import { renderPageThumbnail, clearThumbnailCache, mockPageThumb } from '../../tools/pdfThumbnails.ts';
import { downloadFile, downloadAsZip, timestampForFilename } from '../../conversion/download.ts';
import { showToast } from '../Toast/Toast.tsx';
import { showPopup, hidePopup, popupShows, showConfirmPopup, showUploadSummaryPopup, type UploadResult } from '../Popup/Popup.tsx';
import { formatBytes, ensureMinDuration, announce } from '../utils/index.ts';
import { toUserErrorInfo, appendSupportContact, FEEDBACK_CONTACT_TEXT } from '../../core/userText/userErrors.ts';
import { ExportSplitDialog, ExtractDialog, PdfJobDialog, PdfResultDialog, ReadyText, pdfJob, type Ready } from './PdfDialogs.tsx';
import { celebrateOnPopup } from '../../effects/Confetti/Confetti.ts';
import { pdfQuality } from '../store/store.ts';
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
import type { FileCardActions, PageCardActions, WatermarkCardActions, DropzoneActions } from './PdfGrids.tsx';
import type { FileActions, MergeActions, OrganizeActions, WatermarkActions } from './PdfPanels.tsx';
import { PdfEditor, editorIsEmpty, type EditorActions, type EditorView } from './PdfEditor.tsx';
import { attachGridDrag } from './gridDrag.ts';
import { pdfInput, pdfShell, pdfShellHandlers } from './pdfShell.ts';
import {
  PAGE_THUMB_WIDTH, hasBaseBitmap, wmDisposeBitmaps, wmEnsureEncodeFont, wmForgetFont, wmHasNoText,
  wmKickVisible, wmRedrawNow, wmRenderCard, wmStopRedraw, wmTextHasInvalidChars,
} from './watermarkPreview.ts';

// ---------------------------------------------------------------------------
// What is on screen
// ---------------------------------------------------------------------------

const CLOSED: EditorView = { trayOpen: false, range: null, keyboardMode: false };
let view = CLOSED;
/** False while another surface is on screen; `session` is kept meanwhile. */
let shown = false;
let error = '';

/**
 * Paint the editor from `session`, which is plain data: whatever changes it
 * calls this. Synchronous, so the caller can focus what it painted.
 */
function repaint(change: Partial<EditorView> = {}): void {
  view = { ...view, ...change };
  if (!shown) return;
  flushSync(() => pdfShell.set({
    tool: session.activeTool,
    layout: editorIsEmpty() ? 'ws-empty-layout' : 'ws-extract-layout',
    body: createElement(PdfEditor, { actions: editorActions, view, watermarkProblem: wmDownloadDisabled().reason ?? '' }),
    error,
  }));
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
    showTool();
    if (session.pages.length > 0) kickPageThumbs();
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

let initialized = false;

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
  if (level !== 'lossless' && results.length > 0) {
    // The dialog still reads "Stitching your pages..." from whichever job called
    // us. Compressing a big scan takes seconds, and a message describing work
    // that already finished reads as a hang. The heading moves with it.
    pdfJob.set({
      ...pdfJob.get(),
      title: 'Compressing...',
      text: results.length > 1
        ? `Compressing ${results.length} PDFs. The first one takes a little longer.`
        : 'Compressing your PDF. The first one takes a little longer.',
      // A way out. Worst case here is the first-ever use on a large scan over a
      // slow line: a 16 MB engine fetch, a WASM compile and the pass itself,
      // behind a spinner whose only other exit was the 10-minute worker timeout.
      //
      // Safe by construction: the edit finished before this step started, so
      // skipping hands back the finished document uncompressed - precisely what
      // Original quality would have produced. Nothing the user asked for is lost.
      onSkipCompression: cancelPdfOutputCompression,
    });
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
  const showProgress = () => {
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
    pdfJob.set({ ...pdfJob.get(), text: position ? `${position} · ${line}` : line });
  };
  if (popupShows(PdfJobDialog)) ticker = setInterval(showProgress, 1000);
  try {
    lastPdfResult = await compressPdfOutputs(results, level, (p, index, total) => {
      latest = p;
      position = total > 1 ? `PDF ${index + 1} of ${total}` : '';
      showProgress();
    });
  } finally {
    if (ticker) clearInterval(ticker);
    pdfJob.set({ ...pdfJob.get(), onSkipCompression: undefined });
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
      ? ` Compression stopped early, after ${formatBytes(saved)}.`
      : ' Compression skipped, your pages are untouched.';
  }
  return ` Compressed ${formatBytes(c.before)} → ${formatBytes(c.after)}.`;
}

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
  const input = pdfInput.current;
  if (!input) return;
  replaceOnPick = replace;
  input.multiple = multiple;
  input.click();
}

const EAGER_LIMIT = 50;

const MAX_FILES = ABSOLUTE_MAX_FILES;
const MAX_TOTAL_PAGES = 300;

// ---------------------------------------------------------------------------
// Init + Tab switching
// ---------------------------------------------------------------------------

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

/** Called through the lazy workspace module when entering PDF mode.
 * @runtimewired
 */
export function initPdfWorkspace() {
  shown = true;
  // Coming back to the editor: the listeners and the state are still there.
  if (initialized) {
    showTool();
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

  pdfShellHandlers.pickTool = (tool) => {
    session.activeTool = tool;
    showTool();
    markDirty('manifest');
  };
  pdfShellHandlers.pickFiles = (files) => {
    const replacing = replaceOnPick;
    replaceOnPick = false;
    if (files.length) void handleFiles(files, replacing);
  };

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

  showTool();
}

function handleGlobalKeydown(e: KeyboardEvent) {
  if (!shown || !initialized || session.activeTool !== 'organize') return;
  // An empty grid still answers Ctrl+Z when deleting every page emptied it.
  if (!session.pages.length && !history.length) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
    if (!history.length) return;
    e.preventDefault();
    if (undo()) showTool();
  } else if (
    (e.ctrlKey || e.metaKey) &&
    (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
  ) {
    if (!redoStack.length) return;
    e.preventDefault();
    if (redo()) showTool();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (!session.selected.size) return;
    e.preventDefault();
    deleteSelected();
  } else if (e.key === 'Escape') {
    if (!session.selected.size) return;
    e.preventDefault();
    setSelection(new Set());
  }
}

/** Open the active tool, or show it again after its files or pages changed. Closes the phone's tray. */
function showTool(change: Partial<EditorView> = { trayOpen: false }): void {
  error = '';
  if (session.activeTool === 'watermark') {
    // Organize adds pages without going through onFilesMutated.
    wmSyncWithFiles();
    wmRebuildFlatPages();
    session.wmLastClicked = -1;
  } else if (session.activeTool === 'organize') {
    derivePages();
  }
  repaint({ range: null, away: undefined, ...change });
  if (!shown) return;
  if (session.activeTool === 'merge') kickMergeThumbs();
  else if (session.activeTool === 'organize') kickPageThumbs();
  else if (session.files.length) void prepareWatermark();
}

/** The font is needed to check the text and to draw the stamp; the pages can be drawn without it. */
async function prepareWatermark(): Promise<void> {
  await wmEnsureEncodeFont();
  repaint();
  wmRedrawNow();
}

/** Build the Organize pages from the files, on the first visit and whenever they were dropped. */
function derivePages(): void {
  if (session.organizeInitialized && session.pages.length > 0) return;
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
// Merge
// ---------------------------------------------------------------------------

const mergeActions: MergeActions = {
  ...fileActions,
  remove: (file) => removeFiles(new Set([file.id])),
  removeSelected: () => { if (session.selectedFiles.size) removeFiles(session.selectedFiles); },
  merge: () => { void handleMerge(); },
};

/** Dragging a card outside the selection makes it the whole selection. */
function selectForDrag(selection: Set<number>, id: number): void {
  if (selection.has(id)) return;
  selection.clear();
  selection.add(id);
}

const fileCardActions: FileCardActions = {
  attach: (grid) => attachGridDrag(grid, {
    draggable: '.ws-file-card:not(.ws-dropzone)',
    filter: '.ws-file-remove',
    idOf: (card) => Number(card.dataset.fileId),
    onStart: (id) => {
      selectForDrag(session.selectedFiles, id);
      const travelling = session.files.map(f => f.id).filter(f => session.selectedFiles.has(f));
      repaint({ away: new Set(travelling.filter(f => f !== id)) });
      return travelling;
    },
    onEnd: (order, moved) => {
      if (moved) {
        session.files.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        onFilesReordered();
      }
      repaint({ away: undefined });
    },
  }),
  toggle: (file) => {
    if (!session.selectedFiles.delete(file.id)) session.selectedFiles.add(file.id);
    repaint();
    markDirty('manifest');
  },
  remove: (file) => removeFiles(new Set([file.id])),
};

/** Take files out of every tool. The phone's tray stays open, so several can go in a row. */
function removeFiles(ids: ReadonlySet<number>): void {
  session.files = session.files.filter(f => !ids.has(f.id));
  session.lastClickedIdx = -1;
  onFilesMutated();
  if (session.files.length === 0) clearThumbnailCache();
  if (session.pages.length === 0) session.organizeInitialized = false;
  showTool({});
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
      { name: r.name },
    );
  });
}

function kickMergeThumbs() {
  for (const sf of session.files) {
    if (sf.firstPageThumb) continue;
    const gen = renderGeneration;
    queueRender(sf.bytes, 1, (url) => {
      // Drop the result if applyPayload (or any other generational reset)
      // swapped the file array out from under this in-flight render.
      if (gen !== renderGeneration) return;
      sf.firstPageThumb = url;
      repaint();
    }, PAGE_THUMB_WIDTH);
  }
}

// ---------------------------------------------------------------------------
// Watermark
// ---------------------------------------------------------------------------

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

/** After the text, a style or the watermarked pages change. */
function watermarkChanged(change?: Partial<EditorView>): void {
  repaint(change);
  wmKickVisible();
  markDirty('manifest');
}

function selectWatermarkPages(keys: Set<string>): void {
  session.wmSelected = keys;
  watermarkChanged({ range: null });
}

const watermarkCardActions: WatermarkCardActions = {
  toggle: (idx, shift) => {
    if (shift && session.wmLastClicked >= 0) {
      const lo = Math.min(idx, session.wmLastClicked);
      const hi = Math.max(idx, session.wmLastClicked);
      for (let i = lo; i <= hi; i++) wmSelectIdx(i);
    } else if (wmIsSelected(idx)) wmDeselectIdx(idx);
    else wmSelectIdx(idx);
    session.wmLastClicked = idx;
    watermarkChanged({ range: null });
  },
  nearScreen: (idx) => { void wmRenderCard(idx); },
};

const watermarkActions: WatermarkActions = {
  ...fileActions,
  remove: (file) => removeFiles(new Set([file.id])),
  typeRange: (field, text) => {
    const parsed = text.trim() ? wmParseRangeToSelection(text) : new Set<string>();
    if (parsed) session.wmSelected = parsed;
    const range = { field, text, invalid: !parsed };
    if (parsed) watermarkChanged({ range });
    else repaint({ range });
  },
  selectAll: () => selectWatermarkPages(wmAllKeys()),
  deselectAll: () => selectWatermarkPages(new Set()),
  setText: (text) => { session.wmSettings.text = text; watermarkChanged(); },
  setStyle: (change) => { Object.assign(session.wmSettings, change); watermarkChanged(); },
  resetStyle: () => { session.wmSettings = { ...WM_DEFAULTS, text: session.wmSettings.text }; watermarkChanged(); },
  download: () => { void handleWatermarkExport(); },
};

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
          { count: out.length, what: 'watermarked PDFs' },
        );
      } else {
        showPdfSuccessModal(
          'PDF watermarked! \u{1F389}',
          { name: out[0].name },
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
          { count: results.length, what: 'source PDFs' },
        );
      } else {
        showPdfSuccessModal(
          'PDF saved! \u{1F389}',
          { name: results[0].name },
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
        { name: results[0].name },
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
        { name: results[0].name },
      );
    },
  );
}

/**
 * Tear down DOM-side state without losing module state. Use this on app-mode
 * switch out (e.g. from /pdf to /) so re-entering preserves files, page order,
 * selections, and watermark settings. resetAll() is the destructive cousin.
 * @runtimewired
 */
export function cleanup() {
  view = CLOSED;
  error = '';
  // The page previews and the font stay cached, so coming back is instant.
  wmStopRedraw();
  if (!shown) return;
  shown = false;
  flushSync(() => pdfShell.set({ tool: session.activeTool, body: null, error }));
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
  clearThumbnailCache();
  // Reset watermark state
  session.wmSettings = { ...WM_DEFAULTS };
  session.wmFlatPages = [];
  wmDisposeBitmaps();
  wmForgetFont();
  wmStopRedraw();
  // Drop the saved session so reload doesn't ghost-restore.
  persistor.clear();
  showTool();
}


/** Rebuild pages from original files, resets all reorder, rotation, deletion, blank inserts. */
function resetPages() {
  if (!session.files.length) return;
  session.organizeInitialized = false;
  showTool();
}




const dropzoneActions: DropzoneActions = {
  onPick: (multi) => openPicker(multi),
  onFiles: (files) => { void handleFiles(files); },
};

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
  if (accepted.length) announce(`Added ${accepted.length === 1 ? accepted[0].name : `${accepted.length} files`}.`);

  // Single delta path: onFilesMutated does the surgical pages append + the
  // watermark/organize/file-selection updates against the prev knownFileIds
  // snapshot. The active-tool branches just handle render + thumb-kick.
  onFilesMutated();
  // Merge keeps the phone's tray open: its file list is in there.
  showTool(session.activeTool === 'merge' ? {} : undefined);
}

// ---------------------------------------------------------------------------
// Organize
// ---------------------------------------------------------------------------

const organizeActions: OrganizeActions = {
  ...fileActions,
  remove: (file) => removeFiles(new Set([file.id])),
  restore: resetPages,
  typeRange: (field, text) => {
    const parsed = text.trim() ? parseSelectionRange(text) : new Set<number>();
    const range = { field, text, invalid: !parsed };
    if (parsed) setSelection(parsed, range);
    else repaint({ range });
  },
  selectAll: () => setSelection(new Set(session.pages.map(p => p.pageId))),
  deselectAll: () => setSelection(new Set()),
  move: (dir) => { if (moveSelection(dir)) showTool(); },
  extract: () => { void handleExtractClick(); },
  save: () => { void handleSave(); },
};

function setSelection(next: Set<number>, range: EditorView['range'] = null): void {
  session.selected = next;
  repaint({ range });
  markDirty('manifest');
}

function toggleSelection(idx: number, shift: boolean, ctrl = false) {
  const next = new Set(session.selected);
  const id = session.pages[idx].pageId;
  // Ctrl/Cmd+Click is an explicit non-contiguous toggle and overrides Shift -
  // matches the Windows/macOS multi-select convention so power users can
  // pick or unpick a single page without disturbing the rest of a Shift range.
  if (shift && !ctrl && next.size > 0) {
    const idxs = [idx, ...selectedOrgIndices()];
    for (let i = Math.min(...idxs); i <= Math.max(...idxs); i++) next.add(session.pages[i].pageId);
  } else if (!next.delete(id)) next.add(id);
  session.lastClickedIdx = idx;
  setSelection(next);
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
      { name: r.name },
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
        { count: results.length, what: 'PDFs' },
      );
    } else if (results.length === 1) {
      showPdfSuccessModal(
        'PDF saved! \u{1F389}',
        { name: results[0].name },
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
  showPopup(createElement(ExportSplitDialog, { ...opts, onClose: hidePopup }));
}

async function handleExtractClick() {
  const indices = selectedOrgIndices();
  if (indices.length === 0) return;
  if (indices.length === 1) { doExtract(indices, false); return; }
  showExtractModal(indices);
}


function showExtractModal(indices: number[]) {
  showPopup(createElement(ExtractDialog, {
    count: indices.length,
    onExtract: (asOne) => { void doExtract(indices, asOne); },
    onClose: hidePopup,
  }));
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
        { text: `${extractCount} ${pageWord} extracted, ready to download.` },
      );
    },
    1000,
    () => offerPartialPdfResult(allResults, zipName),
  );
}

const pageCardActions: PageCardActions = {
  attach: (grid) => attachGridDrag(grid, {
    draggable: '.ws-page-slot',
    filter: '.ws-page-delete, .ws-page-rotate, .ws-page-insert, .ws-page-plus',
    idOf: (slot) => Number(slot.dataset.pageId),
    onStart: (id) => {
      selectForDrag(session.selected, id);
      const travelling = selectedOrgIndices().map(i => session.pages[i].pageId);
      repaint({ away: new Set(travelling.filter(p => p !== id)), range: null });
      return travelling;
    },
    onEnd: (order, moved) => {
      if (moved || session.selected.size > 1) {
        pushHistory();
        session.pages.sort((a, b) => order.indexOf(a.pageId) - order.indexOf(b.pageId));
      }
      showTool();
    },
  }),
  toggle: toggleSelection,
  insert: (idx) => insertBlankPage(idx),
  insertBeside: (side) => {
    const sorted = selectedOrgIndices();
    if (sorted.length) insertBlankPage(side === 'before' ? sorted[0] : sorted[sorted.length - 1] + 1);
  },
  move: (dir) => {
    if (!moveSelection(dir)) return;
    showTool();
    // Moving a card in the page takes focus off it.
    document.querySelector<HTMLElement>(`.ws-page-card[data-page-idx="${selectedOrgIndices()[0]}"]`)?.focus();
  },
  remove: (idx) => deletePage(idx),
  rotate: (page) => {
    pushHistory();
    page.rotation = ((page.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    repaint();
  },
  nearScreen: (idx) => queuePageThumb(idx),
  keyboardMode: (on) => { if (view.keyboardMode !== on) repaint({ keyboardMode: on }); },
};

const editorActions: EditorActions = {
  dropzone: dropzoneActions,
  fileCards: fileCardActions,
  merge: mergeActions,
  pageCards: pageCardActions,
  organize: organizeActions,
  watermarkCards: watermarkCardActions,
  watermark: watermarkActions,
  openTray: (open) => repaint({ trayOpen: open }),
};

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

  showTool();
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
  showTool();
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
    showTool();
  });
}


// ---------------------------------------------------------------------------
// Thumbnail rendering
// ---------------------------------------------------------------------------

/** The first pages at once, the rest as they come near the screen. */
function kickPageThumbs() {
  for (let i = 0; i < Math.min(EAGER_LIMIT, session.pages.length); i++) queuePageThumb(i);
}

function queuePageThumb(idx: number) {
  const entry = session.pages[idx];
  if (!entry || entry.thumbnail || entry.type === 'blank') return;
  const sf = session.files.find(f => f.id === entry.sourceFileId);
  if (!sf) return;
  const gen = renderGeneration;
  queueRender(sf.bytes, entry.sourcePageNum, (url) => {
    // Restore, Clear and Replace all bump renderGeneration. Drop late
    // callbacks - pasting an old document's thumbnail into the new one's
    // card would scramble the grid.
    if (gen !== renderGeneration) return;
    // Find the page by pageId, not by index: a reorder, delete or insert
    // while the render was queued moves pages, and undo/redo replace them
    // with copies.
    entry.thumbnail = url;
    const page = session.pages.find(pg => pg.pageId === entry.pageId);
    if (!page) return;
    page.thumbnail ??= url;
    repaint();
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
  pdfJob.set({ title: `${verb}...`, text: subtext, onStop: () => controller.abort() });
  showPopup(createElement(PdfJobDialog), { persistent: true, onEscape: () => controller.abort() });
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

  showPopup(createElement(PdfResultDialog, {
    title: 'Stopped',
    message: createElement(ReadyText, {
      ready: done.length === 1 ? { name: done[0].name } : { count: done.length },
      stopped: true,
    }),
    downloadLabel: done.length > 1 ? `Download ${done.length} files (.zip)` : 'Download',
    onDownload: redownloadLastPdfResult,
    onDone: hidePopup,
  }));
}

function redownloadLastPdfResult(): Promise<unknown> | void {
  if (lastPdfResult.length === 0) return;
  if (lastPdfResult.length === 1) downloadFile(lastPdfResult[0].bytes, lastPdfResult[0].name);
  // Returned so the button's repeat-click guard (PopupButton) holds
  // until the ZIP is built. `downloadAsZip` reports its own failures and
  // never rejects.
  else return downloadAsZip(lastPdfResult, lastPdfZipName!);
}

function showPdfSuccessModal(title: string, ready: Ready) {
  showPopup(createElement(PdfResultDialog, {
    title,
    frog: true,
    // Added here rather than at the call sites: every tool routes its result
    // through `setPdfResult` and its dialog through here.
    message: createElement(ReadyText, { ready, note: compressionNote() }),
    // Names the result rather than the gesture, matching Convert and Compress.
    downloadLabel: lastPdfResult.length > 1 ? `Download ${lastPdfResult.length} files (.zip)` : 'Download',
    onDownload: redownloadLastPdfResult,
    onDone: hidePopup,
  }));

  celebrateOnPopup(document.getElementById('popup'));
  // Deliberately no automatic download - see the note in `actions.ts`. The
  // edit is finished and the file is held; the button is what sends it.
}

let errorTimeout: ReturnType<typeof setTimeout> | null = null;

function showError(msg: string) {
  error = msg;
  repaint();
  if (errorTimeout) clearTimeout(errorTimeout);
  errorTimeout = setTimeout(() => { error = ''; repaint(); }, 5000);
}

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
    wmForgetFont();
    lastPdfCompression = null;
    wmStopRedraw();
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
  setActiveTool(t: Tool) { session.activeTool = t; },
  setInitialized(v: boolean) { initialized = v; },
  setShown(v: boolean) { shown = v; },
  /** Show the seeded state in the page around the editor, which the test has rendered. */
  show() { shown = true; showTool(); },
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
  hasWmBaseBitmap: (idx: number) => {
    const e = session.wmFlatPages[idx];
    return e ? hasBaseBitmap(wmKey(e)) : false;
  },
  renderWmCardForTest: (idx: number) => wmRenderCard(idx),
  /** Set up state for a tab and show it in the page around the editor, which the test has rendered. */
  setupForTest(tab: Tool, sfs: SourceFile[]): HTMLElement {
    cleanup();
    shown = true;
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
    showTool();
    return document.getElementById('pdf-tool-content')!;
  },
};
