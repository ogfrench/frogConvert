/**
 * The watermark preview: each page is drawn once by pdf.js, then every change
 * of text or style redraws that picture and the stamp onto the card's canvas.
 */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { hexToRgb, placementCoords, tilePositions, rotatedOrigin } from '../../tools/pdfWatermark.ts';
import { renderPageBitmap } from '../../tools/pdfThumbnails.ts';
import { session, wmIsSelected, wmKey } from './pdfSession.ts';

export const PAGE_THUMB_WIDTH = 320;

interface Preview {
  canvas: HTMLCanvasElement;
  onDrawn: () => void;
}
const previews = new Map<string, Preview>();

/** The cards on screen, by page key. Returns the way to take one off again. */
export function registerPreview(key: string, preview: Preview): () => void {
  previews.set(key, preview);
  return () => { if (previews.get(key) === preview) previews.delete(key); };
}

let wmTextEncodeFont: { font: any; doc: PDFDocument } | null = null;

// Rendered once per page and reused across every settings change.
const wmBaseBitmaps = new Map<string, { bitmap: ImageBitmap; pdfWidth: number; pdfHeight: number }>();
// File ids are never reused, so a removed file's entries are unreachable;
// evicting the oldest bounds the map. 200 x ~225 KB is about 45 MB.
const WM_BITMAP_CACHE_MAX = 200;
let wmRafId: number | null = null;

export const hasBaseBitmap = (key: string): boolean => wmBaseBitmaps.has(key);

/** Close every cached `ImageBitmap` and empty the map. */
export function wmDisposeBitmaps() {
  for (const v of wmBaseBitmaps.values()) v.bitmap.close?.();
  wmBaseBitmaps.clear();
}

export function wmStopRedraw() {
  if (wmRafId !== null) { cancelAnimationFrame(wmRafId); wmRafId = null; }
}

export function wmForgetFont() { wmTextEncodeFont = null; }

export async function wmEnsureEncodeFont(): Promise<any | null> {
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
/** False until the font has loaded. */
export function wmTextHasInvalidChars(): boolean {
  if (!wmTextEncodeFont) return false;
  if (_wmTextEncodeProbe?.text === session.wmSettings.text) return _wmTextEncodeProbe.bad;
  let bad = false;
  try { wmTextEncodeFont.font.encodeText(session.wmSettings.text); } catch { bad = true; }
  _wmTextEncodeProbe = { text: session.wmSettings.text, bad };
  return bad;
}

/** Whether a stamp would show at all. */
export const wmHasNoText = (): boolean => !session.wmSettings.text.trim() || wmTextHasInvalidChars();

/** Redraw every card on the next frame; several changes within one frame become one redraw. */
export function wmKickVisible() {
  if (wmRafId !== null) return;
  wmRafId = requestAnimationFrame(() => {
    wmRafId = null;
    wmRedrawNow();
  });
}

/**
 * Frame-constant values for one repaint pass. All cards in a single
 * `wmRedrawNow` share these, so they're computed once per frame instead of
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

export function wmRedrawNow() {
  wmStopRedraw();
  if (!previews.size) return;
  const frame = wmBuildFrame();
  session.wmFlatPages.forEach((_, idx) => { void wmRenderCard(idx, frame); });
}

export async function wmRenderCard(idx: number, frame: WmFrame | null = wmBuildFrame()) {
  const entry = session.wmFlatPages[idx];
  if (!entry) return;
  const key = wmKey(entry);
  const sf = session.files.find(f => f.id === entry.fileId);
  if (!sf || !previews.has(key)) return;

  let base = wmBaseBitmaps.get(key);
  const fresh = !base;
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

  // Looked up again: the card may have gone while the page was drawn.
  const preview = previews.get(key);
  if (!preview) return;
  // Settings may have changed too, while the page was drawn.
  wmCompositeCard(preview.canvas, idx, base, fresh ? wmBuildFrame() : frame);
  preview.onDrawn();
}

/**
 * Sync paint: blit base bitmap, then draw the watermark overlay if `frame` is
 * non-null and this card is selected. Reuses the engine's placement helpers
 * (`tilePositions`, `placementCoords`, `rotatedOrigin`) and the cached pdf-lib
 * Helvetica metrics so tile geometry matches the export pixel-for-pixel.
 */
function wmCompositeCard(
  canvas: HTMLCanvasElement,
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

  if (canvas.width !== pxW) canvas.width = pxW;
  if (canvas.height !== pxH) canvas.height = pxH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, pxW, pxH);
  ctx.drawImage(bitmap, 0, 0, pxW, pxH);

  if (!frame || !wmIsSelected(idx)) return;

  const { text, fontSize, opacity, rotation, repeat, wmW, wmH, fillStyle, radCanvas, tileCache } = frame;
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
