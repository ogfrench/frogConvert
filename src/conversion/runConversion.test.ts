import { describe, it, expect, vi, beforeEach } from "vitest";
import { runConversion, type RunDeps, type RunRequest } from "./runConversion.ts";
import { UnsupportedOutputError } from "../core/FormatHandler/UnsupportedOutputError.ts";
import type { ConvertPathNode, FileData, FileFormat, FormatHandler } from "../core/FormatHandler/FormatHandler.ts";

/** Routing, retry and stop rules, with handlers that run on the main thread. */

const format = (name: string, extra: Partial<FileFormat> = {}): FileFormat =>
    ({ name, format: name, extension: name, mime: `x/${name}`, from: true, to: true, ...extra });

const A = format("a");
const B = format("b");

function handler(name: string, doConvert?: FormatHandler["doConvert"], extra: Partial<FormatHandler> = {}): FormatHandler {
    return {
        name, ready: true, requiresMainThread: true, supportedFormats: [A, B],
        init: vi.fn(async () => {}),
        doConvert: doConvert ?? vi.fn(async (files: FileData[]) => files.map(f => ({ name: f.name.replace(".a", ".b"), bytes: f.bytes }))),
        ...extra,
    } as FormatHandler;
}

const route = (h: FormatHandler): ConvertPathNode[] => [{ handler: h, format: A }, { handler: h, format: B }];
const failing = () => handler("broken", vi.fn(async () => { throw new Error("boom"); }));
const file = (name: string): FileData => ({ name, bytes: new Uint8Array([1, 2, 3]) });

let cancelled = false;
let routes: ConvertPathNode[][][];
let formats: Map<string, FileFormat[]>;
let view: RunDeps["view"];
let graph: RunDeps["graph"];

/** Each call to searchPath takes the next list of routes. */
function deps(...searches: ConvertPathNode[][][]): RunDeps {
    routes = searches;
    graph = {
        searchPath: vi.fn(async function* () { yield* routes.shift() ?? []; }) as unknown as RunDeps["graph"]["searchPath"],
        clearDeadEndPaths: vi.fn(),
        addDeadEndPath: vi.fn(),
        addPathEventListener: vi.fn(),
        removePathEventListener: vi.fn(),
    };
    return {
        graph, formats, view,
        isCancelled: () => cancelled,
        minDuration: async () => {},
        paint: async () => {},
    };
}

function request(files: FileData[], extra: Partial<RunRequest> = {}): RunRequest {
    const h = handler("target");
    return { files, batchSize: files.length, from: { handler: h, format: A }, to: { handler: h, format: B }, quality: "lossless", ...extra };
}

beforeEach(() => {
    cancelled = false;
    formats = new Map([["good", [A, B]], ["broken", [A, B]], ["libreoffice", [A, B]]]);
    view = {
        searching: vi.fn(), preparing: vi.fn(), hopStarted: vi.fn(), routeChosen: vi.fn(), retrying: vi.fn(),
        fileStarted: vi.fn(() => ({ progress: vi.fn(), done: vi.fn() })),
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runConversion", () => {
    it("converts every file along the found route", async () => {
        const good = handler("good");
        const result = await runConversion(request([file("1.a"), file("2.a")]), deps([route(good)]));
        expect(result.outcome).toEqual({ kind: "converted", degraded: false });
        expect(result.files.map(f => f.name)).toEqual(["1.b", "2.b"]);
        expect(view.fileStarted).toHaveBeenLastCalledWith({ number: 2, total: 2, path: expect.any(Array) });
    });

    it("says so when there is no route", async () => {
        const result = await runConversion(request([file("1.a")]), deps([]));
        expect(result.outcome).toEqual({ kind: "notFound" });
    });

    it("marks a failed route as a dead end and retries with the next one", async () => {
        const result = await runConversion(request([file("1.a")]), deps([route(failing())], [route(handler("good"))]));
        expect(result.outcome.kind).toBe("converted");
        expect(graph.addDeadEndPath).toHaveBeenCalledTimes(1);
        expect(view.retrying).toHaveBeenCalledTimes(1);
        // Dead ends are cleared for the first search only.
        expect(graph.clearDeadEndPaths).toHaveBeenCalledTimes(1);
    });

    it("does not spend the retry on an engine this browser cannot serve", async () => {
        const unsupported = handler("broken", vi.fn(async () => { throw new UnsupportedOutputError("no"); }));
        const result = await runConversion(request([file("1.a")]),
            deps([route(unsupported)], [route(failing())], [route(handler("good"))]));
        expect(result.outcome).toEqual({ kind: "converted", degraded: false });
        expect(view.retrying).toHaveBeenCalledTimes(1);
    });

    it("reports the engine's error when the retry finds nothing", async () => {
        const result = await runConversion(request([file("1.a")]), deps([route(failing())], []));
        expect(result.outcome).toMatchObject({ kind: "failed" });
    });

    it("reports a failure when the retried route fails too", async () => {
        const result = await runConversion(request([file("1.a")]), deps([route(failing())], [route(failing())]));
        expect(result.outcome.kind).toBe("failed");
        expect(result.files).toEqual([]);
    });

    it("treats empty output as a failure", async () => {
        const empty = handler("good", vi.fn(async () => [{ name: "1.b", bytes: new Uint8Array() }]));
        const result = await runConversion(request([file("1.a")]), deps([route(empty)], []));
        expect(result.outcome.kind).toBe("failed");
    });

    it("never substitutes another route for a required engine", async () => {
        const office = handler("libreoffice", vi.fn(async () => { throw new Error("boom"); }));
        const required = { requiredHandler: "libreoffice" };
        const failed = await runConversion(request([file("1.a")], { ...required, path: route(office) }), deps([route(handler("good"))]));
        expect(failed.outcome.kind).toBe("requiredRouteFailed");
        expect(graph.searchPath).not.toHaveBeenCalled();

        const missing = await runConversion(request([file("1.a")], required), deps([route(handler("good"))]));
        expect(missing.outcome).toEqual({ kind: "requiredRouteMissing" });
    });

    it("does not run a route this browser rejects", async () => {
        const good = handler("good");
        const result = await runConversion(request([file("1.a")], { rejects: () => true }), deps([route(good)]));
        expect(result.outcome).toEqual({ kind: "rejected" });
        expect(good.doConvert).not.toHaveBeenCalled();
    });

    it("keeps the finished files when stopped part way", async () => {
        const good = handler("good", vi.fn(async (files: FileData[]) => {
            if (files[0].name === "2.a") cancelled = true;
            return [{ name: files[0].name.replace(".a", ".b"), bytes: files[0].bytes }];
        }));
        const result = await runConversion(request([file("1.a"), file("2.a"), file("3.a")]), deps([route(good)]));
        expect(result.outcome).toEqual({ kind: "cancelled" });
        expect(result.files.map(f => f.name)).toEqual(["1.b"]);
        expect(good.doConvert).toHaveBeenCalledTimes(2);
    });

    it("tells the view whether a route can be stopped mid-file", async () => {
        await runConversion(request([file("1.a")]), deps([route(handler("good"))]));
        expect(view.routeChosen).toHaveBeenCalledWith(false);
    });

    it("claims a quality level only when the output engine reads it", async () => {
        const plain = await runConversion(request([file("1.a")], { quality: "low" }), deps([route(handler("good"))]));
        expect(plain.quality).toEqual({ applicable: false, applied: null });
        const reads = handler("good", undefined, { usesQuality: true });
        const used = await runConversion(request([file("1.a")], { quality: "low" }), deps([route(reads)]));
        expect(used.quality).toEqual({ applicable: true, applied: "low" });
    });
});
