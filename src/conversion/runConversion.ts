/**
 * Converting a batch: find a route, run it hop by hop, retry once on a dead end.
 *
 * No DOM, no dialogs and no module state. Everything it needs comes in through
 * {@link RunDeps}, everything it has to say goes out through {@link RunView},
 * and what happened comes back as one {@link RunOutcome}.
 */
import type {
    ConvertPathNode, FileData, FileFormat, FormatHandler, ProgressEvent, QualityPreset,
} from "../core/FormatHandler/FormatHandler.ts";
import type { TraversionGraph } from "../core/TraversionGraph/TraversionGraph.ts";
import { UnsupportedOutputError } from "../core/FormatHandler/UnsupportedOutputError.ts";
import { hopQualityArgs, resolveAutoQuality } from "../core/compression/hopQuality.ts";
import { toUserErrorInfo, type UserErrorInfo } from "../core/userText/userErrors.ts";
import { routeQualityNotice } from "../core/userText/routeQuality.ts";
import { runInWorker, warmHandler, WORKER_TIMEOUT_MS } from "./workerClient.ts";

export interface FileProgress {
    progress: (p: ProgressEvent) => void;
    done: () => void;
}

export interface RunView {
    /** Looking for a route. */
    searching: () => void;
    /** An engine on the route has to load before it can run. */
    preparing: (output: FileFormat) => void;
    fileStarted: (file: { number: number; total: number; path: ConvertPathNode[] }) => FileProgress;
    /** A hop is about to run, so stopping is on offer. */
    hopStarted: () => void;
    /** False when a hop runs on the main thread and cannot be interrupted mid-file. */
    routeChosen: (canStopMidFile: boolean) => void;
    /** The first route failed and another is being looked for. */
    retrying: () => void;
}

export interface RunDeps {
    graph: Pick<TraversionGraph, "searchPath" | "clearDeadEndPaths" | "addDeadEndPath" | "addPathEventListener" | "removePathEventListener">;
    formats: Map<string, FileFormat[]>;
    view: RunView;
    isCancelled: () => boolean;
    /** Holds a phase on screen long enough to be read. */
    minDuration: (since: number, ms?: number) => Promise<unknown>;
    paint: () => Promise<void>;
}

export interface RunRequest {
    files: FileData[];
    /** Files in the whole batch, including any passed through before this run. */
    batchSize: number;
    from: ConvertPathNode;
    to: ConvertPathNode;
    quality: QualityPreset | "auto";
    /** A route already decided on, such as the Office engine. Skips the search. */
    path?: ConvertPathNode[] | null;
    /** No other route may stand in, because it would lower the output quality. */
    requiredHandler?: string;
    /** Returns true for a route this browser cannot run. */
    rejects?: (path: ConvertPathNode[]) => boolean;
    /** Finished files are added here as they come, so they survive a throw. */
    into?: FileData[];
}

export type RunOutcome =
    | { kind: "converted"; degraded: boolean }
    | { kind: "notFound" }
    | { kind: "failed"; error: UserErrorInfo }
    | { kind: "requiredRouteMissing" }
    | { kind: "requiredRouteFailed"; error: UserErrorInfo | null }
    | { kind: "rejected" }
    | { kind: "cancelled" };

/** What the route actually compressed at, for the result dialog. */
export interface AppliedQuality {
    /** "Automatic" already resolved to its tier; null when nothing applied it. */
    applied: QualityPreset | null;
    /** False when the output format's engine does not read the setting. */
    applicable: boolean;
}

export interface RunResult {
    outcome: RunOutcome;
    /** Finished files, kept even when the run stopped part way. */
    files: FileData[];
    quality: AppliedQuality;
}

/** True when every hop runs in a worker, so a stop can interrupt it. */
function canStopMidFile(path: ConvertPathNode[]): boolean {
    return path.every(node => !node.handler?.requiresMainThread);
}

/**
 * True when the main thread can leave this handler unloaded: the worker runs
 * it and loads its own copy, and the format cache already answers what it
 * supports. See FormatHandler.initInWorker.
 */
function loadsInWorker(handler: FormatHandler, formats: RunDeps["formats"]): boolean {
    return !!handler.initInWorker && !handler.requiresMainThread && !!formats.get(handler.name);
}

async function preInitPath(deps: RunDeps, path: ConvertPathNode[]) {
    for (let i = 0; i < path.length - 1; i++) {
        if (deps.isCancelled()) return;
        const handler = path[i + 1].handler;
        if (loadsInWorker(handler, deps.formats)) {
            warmHandler(handler.name);
            continue;
        }
        if (handler.ready) continue;
        const downloadStart = performance.now();
        deps.view.preparing(path[i + 1].format);
        try {
            await handler.init();
            if (handler.supportedFormats) deps.formats.set(handler.name, handler.supportedFormats);
            await deps.minDuration(downloadStart, 1200);
        } catch {
            // Running the path retries init and reports the failure.
        }
    }
}

async function findPath(deps: RunDeps, from: ConvertPathNode, to: ConvertPathNode, keepDeadEnds: boolean): Promise<ConvertPathNode[] | null> {
    const { graph, view } = deps;
    if (!keepDeadEnds) graph.clearDeadEndPaths();
    view.searching();
    const onSearch = (state: string) => { if (state === "searching") view.searching(); };
    graph.addPathEventListener(onSearch);
    try {
        const start = performance.now();
        await deps.paint();
        for await (const path of graph.searchPath(from, to, true)) {
            if (deps.isCancelled()) return null;
            if (path.at(-1)?.handler === to.handler) path[path.length - 1] = to;
            await deps.minDuration(start, 1200);
            await preInitPath(deps, path);
            return deps.isCancelled() ? null : path;
        }
        return null;
    } finally {
        graph.removePathEventListener(onSearch);
    }
}

async function runHop(
    handler: FormatHandler,
    files: FileData[],
    input: FileFormat,
    output: FileFormat,
    args: ReturnType<typeof hopQualityArgs>,
    onProgress?: (p: ProgressEvent) => void,
): Promise<FileData[]> {
    if (!handler.requiresMainThread) return runInWorker(handler.name, files, input, output, args, onProgress);

    // Same rule as the worker: ten minutes without a word from the engine, not
    // ten minutes in total.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rejectTimeout: (e: Error) => void = () => {};
    const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => rejectTimeout(new Error(
            `Conversion timed out after ${WORKER_TIMEOUT_MS / 60000} minutes without progress.`)), WORKER_TIMEOUT_MS);
    };
    const timeout = new Promise<never>((_, reject) => { rejectTimeout = reject; });
    arm();
    try {
        return await Promise.race([
            handler.doConvert(files, input, output, args, (p) => { arm(); onProgress?.(p); }),
            timeout,
        ]);
    } finally {
        clearTimeout(timer);
    }
}

interface Attempt {
    files: FileData[] | null;
    error: UserErrorInfo | null;
    quality: AppliedQuality;
    /** The engine cannot serve this browser; see UnsupportedOutputError. */
    unsupported?: boolean;
}

/** Enough to pass every engine that could claim one format. */
const MAX_UNSUPPORTED_SKIPS = 8;

async function attemptPath(
    deps: RunDeps,
    files: FileData[],
    path: ConvertPathNode[],
    quality: RunRequest["quality"],
    onProgress: (p: ProgressEvent) => void,
): Promise<Attempt> {
    deps.view.hopStarted();

    // "Automatic" reads the sources and picks a tier once for the whole route,
    // so an already-low-quality input isn't compressed a second time.
    const requested: QualityPreset = quality === "auto"
        ? await resolveAutoQuality(files.map(f => ({ bytes: f.bytes, mime: path[0]?.format.mime ?? "" })))
        : quality;
    // Only the last hop produces the file the user keeps, so only its engine
    // decides whether the level applied; a lossless target never does. A path
    // of one node is zero hops: nothing ran at all.
    const finalHop = path.length >= 2 ? path[path.length - 1] : undefined;
    const applicable = !!finalHop?.handler?.usesQuality && !finalHop.format.lossless;
    const applied: AppliedQuality = { applicable, applied: applicable ? requested : null };
    const stopped: Attempt = { files: null, error: null, quality: applied };

    for (let i = 0; i < path.length - 1; i++) {
        if (deps.isCancelled()) return stopped;
        const handler = path[i + 1].handler;
        try {
            let supported = deps.formats.get(handler.name);
            if (!handler.ready && !loadsInWorker(handler, deps.formats)) {
                await handler.init();
                if (!handler.ready) throw `Handler "${handler.name}" not ready after init.`;
                if (handler.supportedFormats) {
                    deps.formats.set(handler.name, handler.supportedFormats);
                    supported = handler.supportedFormats;
                }
            }
            if (!supported) throw `Handler "${handler.name}" doesn't support any formats.`;
            const input = supported.find(c => c.from && c.mime === path[i].format.mime && c.format === path[i].format.format);
            if (!input) throw `Handler "${handler.name}" doesn't support input format "${path[i].format.format}" (${path[i].format.mime}).`;

            // Only the last hop reports progress: intermediate hops would fill
            // the bar twice. One quality rule across every surface.
            const isLastHop = i === path.length - 2;
            const args = hopQualityArgs({ target: path[i + 1].format, isLastHop, requested });
            files = await runHop(handler, files, input, path[i + 1].format, args, isLastHop ? onProgress : undefined);

            await deps.paint();
            if (files.some(f => !f.bytes.length)) throw "Output is empty.";
        } catch (e) {
            if (deps.isCancelled()) return stopped;
            console.error(handler.name, `${path[i].format.format} → ${path[i + 1].format.format}`, e);
            deps.graph.addDeadEndPath(path.slice(0, i + 2));
            return { files: null, error: toUserErrorInfo(e), quality: applied, unsupported: e instanceof UnsupportedOutputError };
        }
    }

    return deps.isCancelled() ? stopped : { files, error: null, quality: applied };
}

export async function runConversion(request: RunRequest, deps: RunDeps): Promise<RunResult> {
    const { from, to, quality, batchSize, requiredHandler, rejects } = request;
    const files = request.into ?? [];
    let degraded = false;
    let applied: AppliedQuality = { applied: null, applicable: true };
    const end = (outcome: RunOutcome): RunResult => ({ outcome, files, quality: applied });

    let path = request.path ?? await findPath(deps, from, to, false);
    if (!path) return end(deps.isCancelled() ? { kind: "cancelled" } : { kind: "notFound" });
    if (requiredHandler && !path.some(n => n.handler?.name === requiredHandler)) return end({ kind: "requiredRouteMissing" });
    if (rejects?.(path)) return end({ kind: "rejected" });
    deps.view.routeChosen(canStopMidFile(path));

    for (let i = 0; i < request.files.length; i++) {
        if (deps.isCancelled()) break;
        const file = { number: i + 1 + (batchSize - request.files.length), total: batchSize };

        const run = async (route: ConvertPathNode[]) => {
            const status = deps.view.fileStarted({ ...file, path: route });
            const attempt = await attemptPath(deps, [request.files[i]], route, quality, status.progress);
            status.done();
            applied = attempt.quality;
            return attempt;
        };

        let attempt = await run(path);
        for (let skips = 0; attempt.unsupported && !requiredHandler && skips < MAX_UNSUPPORTED_SKIPS; skips++) {
            if (deps.isCancelled()) break;
            const next = await findPath(deps, from, to, true);
            if (!next) break;
            if (rejects?.(next)) return end({ kind: "rejected" });
            path = next;
            deps.view.routeChosen(canStopMidFile(path));
            attempt = await run(path);
        }
        if (!attempt.files) {
            if (deps.isCancelled()) break;
            if (requiredHandler) return end({ kind: "requiredRouteFailed", error: attempt.error });
            const firstError = attempt.error;
            deps.view.retrying();
            // Dead ends are kept, so the broken route isn't found again.
            path = await findPath(deps, from, to, true);
            if (!path) {
                if (deps.isCancelled()) break;
                return end(firstError ? { kind: "failed", error: firstError } : { kind: "notFound" });
            }
            if (rejects?.(path)) return end({ kind: "rejected" });
            deps.view.routeChosen(canStopMidFile(path));
            attempt = await run(path);
            if (!attempt.files) {
                if (deps.isCancelled()) break;
                const error = attempt.error ?? firstError;
                return end(error ? { kind: "failed", error } : { kind: "notFound" });
            }
        }

        const notice = routeQualityNotice(
            (path as ConvertPathNode[]).map(n => n.format.format),
            attempt.files.some(f => f.drawnAsImage),
            attempt.files.some(f => f.printableHtml),
        );
        if (notice) {
            degraded = true;
            for (const f of attempt.files) f.notices = [...(f.notices ?? []), notice];
        }
        files.push(...attempt.files);
    }

    return end(deps.isCancelled() ? { kind: "cancelled" } : { kind: "converted", degraded });
}
