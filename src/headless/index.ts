/**
 * frogConvert headless entry point.
 *
 * Loads ALL handlers (including browser-only ones that require Canvas/WebGL/
 * AudioContext) and exposes a conversion API on window for use by the
 * Puppeteer browser bridge (src/mcp/core/browserBridge.ts).
 *
 * This module is built as a separate Vite MPA entry and served at
 * /headless/ so that WASM assets at /wasm/ are reachable
 * from the same origin.
 *
 * Init strategy: fetch cache.json to build the TraversionGraph immediately
 * (no handler.init() calls), signal __headlessReady, then pre-warm all handlers
 * in parallel in the background so WASM is compiled before the first conversion.
 */

import { routeQualityNotice } from "../core/userText/routeQuality.ts";
import { hopQualityArgs } from "../core/compression/hopQuality.ts";
import type { FileData, FileFormat, FormatHandler } from "../core/FormatHandler/FormatHandler.ts";
import { TraversionGraph } from "../core/TraversionGraph/TraversionGraph.ts";
import handlers, { loadBackgroundHandlers } from "../handlers/index.ts";

import { initStaleShellRecovery } from "../pwa/staleShell.ts";
// Headless precaches its own shell too, and disarms the inline boot handler.
initStaleShellRecovery();

let graph: TraversionGraph | null = null;
let supportedFormatCache: Map<string, FileFormat[]> | null = null;

const HEADLESS_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes, matching browserBridge's EVALUATE_TIMEOUT_MS

// Module-level map so the same handler is never inited twice across calls
const handlerInitPromises = new Map<FormatHandler, Promise<void>>();

async function init() {
    try {
        // Run background handler loading and cache fetch in parallel.
        // BASE_URL is injected by Vite (e.g. "/") so cache.json is
        // always found relative to the deployment root regardless of page location.
        const [, cacheData] = await Promise.all([
            loadBackgroundHandlers(),
            fetch(import.meta.env.BASE_URL + "cache.json").then(r => {
                if (!r.ok) throw new Error(`cache.json fetch failed: ${r.status} ${r.statusText}`);
                return r.json();
            })
        ]);

        // cacheData is a JSON-serialised Map, array of [handlerName, FileFormat[]] pairs
        supportedFormatCache = new Map<string, FileFormat[]>(cacheData);
        window.supportedFormatCache = supportedFormatCache;

        graph = new TraversionGraph();
        graph.init(supportedFormatCache, handlers, false);
        window.traversionGraph = graph;

        console.log("frogConvert headless ready");
    } catch (e) {
        console.error("frogConvert headless init failed:", e);
        (window as any).__headlessInitError = String(e);
    } finally {
        // Always signal readiness so the bridge doesn't hang on init failure.
        // If graph is null, subsequent conversion calls will throw with the stored init error.
        (window as any).__headlessReady = true;
    }

    // Pre-warm all handlers in parallel so WASM is compiled before the first
    // conversion request arrives. Errors are logged, lazy init per-conversion
    // will surface them again with a clear message if a handler truly can't be used.
    Promise.all(handlers.map(h => ensureHandlerReady(h).catch(e =>
        console.warn(`[headless] Pre-warm failed for handler '${h.name}':`, e)
    )));
}

/** Encode Uint8Array to base64 without O(n²) string concatenation. */
function uint8ToBase64(bytes: Uint8Array): string {
    const chunkSize = 0x8000; // 32 KB chunks to avoid stack overflow on large arrays
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

/**
 * Look up a format+handler pair from the pre-fetched cache.
 *
 * Heavy handlers (FFmpeg, pandoc, …) only populate handler.supportedFormats
 * after init() runs, so we cannot search handler instances directly.
 * Instead we search supportedFormatCache (fetched from cache.json) and
 * resolve the handler object by name, no init() required.
 */
function findFromCache(
    mime: string,
    extension: string,
    direction: 'from' | 'to'
): { format: FileFormat; handler: FormatHandler } | undefined {
    if (!supportedFormatCache) return undefined;
    for (const [handlerName, formats] of supportedFormatCache) {
        const handler = handlers.find(h => h.name === handlerName);
        if (!handler) continue;
        for (const f of formats) {
            if (f.mime === mime && (f.extension === extension || f.format === extension)) {
                if (direction === 'from' && !f.from) continue;
                if (direction === 'to'   && !f.to)   continue;
                return { format: f, handler };
            }
        }
    }
    return undefined;
}

/** Ensure a handler is initialised, deduplicating concurrent init calls. */
async function ensureHandlerReady(handler: FormatHandler): Promise<void> {
    if (handler.ready) return;
    if (!handler.init) return;
    if (!handlerInitPromises.has(handler)) {
        // A failed init is not remembered: the bridge lives as long as the
        // MCP/REST server, so a remembered failure disabled the handler for good.
        handlerInitPromises.set(handler, handler.init().catch((e) => {
            handlerInitPromises.delete(handler);
            throw e;
        }));
    }
    await handlerInitPromises.get(handler);
    if (!handler.ready) {
        throw new Error(`Handler '${handler.name}' failed to initialise`);
    }
}

(window as any).__frogConvertHeadless = async (
    fileName: string,
    base64: string,
    inputMime: string,
    inputExt: string,
    outputMime: string,
    outputExt: string,
    quality?: string
): Promise<Array<{ fileName: string; base64Bytes: string }>> => {
    if (!graph) {
        const initErr = (window as any).__headlessInitError;
        throw new Error(initErr ? `Headless initialization failed: ${initErr}` : "Headless not yet initialized");
    }

    // Resolve formats from cache, handler.supportedFormats may be empty for
    // heavy handlers (FFmpeg, pandoc) until their init() has run.
    const inputMatch  = findFromCache(inputMime,  inputExt,  'from');
    const outputMatch = findFromCache(outputMime, outputExt, 'to');

    if (!inputMatch)  throw new Error(`Input format ${inputMime} (${inputExt}) not found`);
    if (!outputMatch) throw new Error(`Output format ${outputMime} (${outputExt}) not found`);

    // simpleMode=true, as the native side (findFirstPath) already uses. The
    // graph keys nodes by format, so pinning the last hop to whichever handler
    // the cache lookup happened to name first only rejected good routes: HTML
    // to PDF was "no conversion path" here because the PDF entry found first
    // belonged to another handler than the one that renders HTML.
    const pathsGen = graph.searchPath(
        { format: inputMatch.format,  handler: inputMatch.handler  },
        { format: outputMatch.format, handler: outputMatch.handler },
        true
    );

    const pathResult = await pathsGen.next();
    if (pathResult.done || !pathResult.value) {
        throw new Error(`No conversion path found between ${inputMime} and ${outputMime}`);
    }

    const path = pathResult.value;

    // Decode base64 → Uint8Array. atob throws InvalidCharacterError on
    // malformed input; translate to a clear message so the bridge surfaces
    // something actionable rather than a generic evaluate failure.
    let binaryStr: string;
    try {
        binaryStr = atob(base64);
    } catch {
        throw new Error("Invalid base64 input");
    }
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);

    let currentFiles: FileData[] = [{ name: fileName, bytes }];
    const validQuality = quality === "low" || quality === "high" || quality === "lossless"
      ? quality
      : "medium";

    const conversionPromise = (async () => {
        for (let i = 1; i < path.length; i++) {
            const stepHandler = path[i].handler;
            const prevFormat  = path[i - 1].format;
            const nextFormat  = path[i].format;

            // Lazy init: only initialise the handler when we actually need it.
            // Throws clearly if init fails rather than silently continuing.
            await ensureHandlerReady(stepHandler);

            currentFiles = await stepHandler.doConvert(currentFiles, prevFormat, nextFormat,
                                hopQualityArgs({ target: nextFormat, isLastHop: i === path.length - 1, requested: validQuality }));
        }

        const allWarnings = currentFiles.flatMap(f => f.warnings ?? []);
        // A document that came out as pictures says so, as the web UI does.
        const notice = routeQualityNotice(path.map(n => n.format.format), currentFiles.some(f => f.drawnAsImage));
        if (notice) allWarnings.push(`${notice.title}. ${notice.body}`);
        const warnings = Array.from(new Set(allWarnings));
        return currentFiles.map(f => ({
            fileName:    f.name,
            base64Bytes: uint8ToBase64(f.bytes),
            ...(warnings.length > 0 ? { warnings } : {}),
        }));
    })();

    const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Headless conversion timed out")), HEADLESS_TIMEOUT_MS)
    );

    return Promise.race([conversionPromise, timeoutPromise]);
};

/**
 * Compress a file, in the browser, on behalf of an agent.
 *
 * Not a conversion, and deliberately not routed through
 * `__frogConvertHeadless`: a same-format request resolves to a **zero-hop
 * path**, so the conversion loop above never executes a step and hands the
 * input straight back. That is the exact defect `compress_file` was created to
 * fix, and calling the converter here would reintroduce it one layer down.
 *
 * This exists because `ffmpeg.wasm` refuses to run under Node - its Node entry
 * point throws "ffmpeg.wasm does not support nodejs" on construction - so
 * video and audio were the one gap in the agent surfaces: honestly reported as
 * `unsupported`, but only because of where the code was running. The bridge
 * already ran a real browser for exactly this reason on the conversion side.
 *
 * Uses `compressBatch` itself, so the engine choice, the `auto` probe, the 98%
 * keep-threshold and the per-file reasons are the same ones the web UI and the
 * native agent path use. Only the *location* differs.
 */
(window as any).__frogConvertCompressHeadless = async (
    fileName: string,
    base64: string,
    mimeType: string,
    extension: string,
    level: string,
): Promise<{ fileName: string; base64Bytes: string; originalSize: number; shrunk: boolean; reason?: string; warning?: string }> => {
    if (!graph) {
        const initErr = (window as any).__headlessInitError;
        throw new Error(initErr ? `Headless initialization failed: ${initErr}` : "Headless not yet initialized");
    }

    let binaryStr: string;
    try {
        binaryStr = atob(base64);
    } catch {
        throw new Error("Invalid base64 input");
    }
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);

    const [{ compressForAgents }] = await Promise.all([
        import("../core/compression/compressForAgents.ts"),
    ]);

    const work = (async () => {
        // Every handler the page knows about, initialised on demand by
        // compressBatch through the runner below.
        const [outcome] = await compressForAgents(
            [{ name: fileName, bytes, mime: mimeType, extension }],
            { handlers, level: (level as any) || "auto" },
        );
        return {
            fileName: outcome.name,
            base64Bytes: uint8ToBase64(outcome.bytes),
            originalSize: outcome.originalSize,
            shrunk: outcome.shrunk,
            ...(outcome.reason ? { reason: outcome.reason } : {}),
            ...(outcome.warning ? { warning: outcome.warning } : {}),
        };
    })();

    const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Headless compression timed out")), HEADLESS_TIMEOUT_MS)
    );
    return Promise.race([work, timeoutPromise]);
};

(window as any).__frogConvertCanConvert = async (
    inputMime: string,
    inputExt: string,
    outputMime: string,
    outputExt: string
): Promise<boolean> => {
    if (!graph) return false;

    const inputMatch  = findFromCache(inputMime,  inputExt,  'from');
    const outputMatch = findFromCache(outputMime, outputExt, 'to');

    if (!inputMatch || !outputMatch) return false;

    // simpleMode=true, as the native side (findFirstPath) already uses. The
    // graph keys nodes by format, so pinning the last hop to whichever handler
    // the cache lookup happened to name first only rejected good routes: HTML
    // to PDF was "no conversion path" here because the PDF entry found first
    // belonged to another handler than the one that renders HTML.
    const pathsGen = graph.searchPath(
        { format: inputMatch.format,  handler: inputMatch.handler  },
        { format: outputMatch.format, handler: outputMatch.handler },
        true
    );

    const pathResult = await pathsGen.next();
    return !pathResult.done && !!pathResult.value;
};

init();
