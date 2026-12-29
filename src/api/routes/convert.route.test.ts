// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleConvert } from './convert.ts';
import type { FormatHandler, FileFormat } from '../../core/FormatHandler/FormatHandler.ts';
import type { TraversionGraph } from '../../core/TraversionGraph/TraversionGraph.ts';

vi.mock('../../mcp/core/browserBridge.ts', () => ({
    convertViaBrowser: vi.fn(),
}));

import { convertViaBrowser } from '../../mcp/core/browserBridge.ts';

// ─── helpers ───────────────────────────────────────────────────────────────

const jpegFormat: FileFormat = { name: 'JPEG', mime: 'image/jpeg', extension: 'jpeg', from: true, to: true, format: 'jpeg', internal: 'jpeg' };
const pngFormat: FileFormat  = { name: 'PNG',  mime: 'image/png',  extension: 'png',  from: true, to: true, format: 'png', internal: 'png'  };

function makeHandler(name: string, formats: FileFormat[]): FormatHandler {
    return {
        name,
        ready: true,
        supportedFormats: formats,
        doConvert: vi.fn().mockResolvedValue([{ name: 'output.png', bytes: new Uint8Array([1, 2, 3]) }]),
        init: vi.fn().mockResolvedValue(undefined),
    };
}

function makeGraph(pathNodes: any[] | null): TraversionGraph {
    const gen = (async function* () {
        if (pathNodes) yield pathNodes;
    })();
    return { searchPath: vi.fn().mockReturnValue(gen) } as unknown as TraversionGraph;
}

function makeJsonRequest(body: object): Request {
    return new Request('http://localhost/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}

// ─── tests ─────────────────────────────────────────────────────────────────

describe('handleConvert (size limits)', () => {
    it('returns 413 for JSON body whose base64Bytes exceeds MAX_UPLOAD_MB', async () => {
        vi.resetModules();
        process.env.MAX_UPLOAD_MB = '0';
        const { handleConvert: handleConvertFresh } = await import('./convert.ts');

        const req = {
            headers: { get: (k: string) => k.toLowerCase() === 'content-length' ? '1000000' : null },
        } as unknown as Request;

        const res = await handleConvertFresh(req, [], makeGraph(null));
        expect(res.status).toBe(413);

        delete process.env.MAX_UPLOAD_MB;
        vi.resetModules();
    });

    it('returns 413 for multipart file whose size exceeds MAX_UPLOAD_MB', async () => {
        vi.resetModules();
        process.env.MAX_UPLOAD_MB = '0';
        const { handleConvert: handleConvertFresh } = await import('./convert.ts');

        const req = {
            headers: { get: (k: string) => k.toLowerCase() === 'content-type' ? 'multipart/form-data' : k.toLowerCase() === 'content-length' ? '1000000' : null },
        } as unknown as Request;

        const res = await handleConvertFresh(req, [], makeGraph(null));
        expect(res.status).toBe(413);

        delete process.env.MAX_UPLOAD_MB;
        vi.resetModules();
    });
});

describe('handleConvert (JSON mode)', () => {
    beforeEach(() => {
        vi.mocked(convertViaBrowser).mockReset();
    });

    it('returns converted files via native path when path exists', async () => {
        const handler = makeHandler('TestHandler', [jpegFormat, pngFormat]);
        const path = [
            { format: jpegFormat, handler },
            { format: pngFormat,  handler },
        ];

        const req = makeJsonRequest({
            fileName: 'test.jpg',
            base64Bytes: Buffer.from('hello').toString('base64'),
            inputMime: 'image/jpeg', inputExt: 'jpeg',
            outputMime: 'image/png', outputExt: 'png',
        });

        const res = await handleConvert(req, [handler], makeGraph(path));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(Array.isArray(body)).toBe(true);
        expect(body[0].fileName).toBe('output.png');
        expect(convertViaBrowser).not.toHaveBeenCalled();
    });

    it('falls back to browser bridge when no native path', async () => {
        const handler = makeHandler('TestHandler', [jpegFormat, pngFormat]);
        vi.mocked(convertViaBrowser).mockResolvedValue([{ fileName: 'bridge.png', base64Bytes: 'YWJj' }]);

        const req = makeJsonRequest({
            fileName: 'test.jpg',
            base64Bytes: 'aGVsbG8=',
            inputMime: 'image/jpeg', inputExt: 'jpeg',
            outputMime: 'image/png', outputExt: 'png',
        });

        const res = await handleConvert(req, [handler], makeGraph(null));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body[0].fileName).toBe('bridge.png');
        expect(convertViaBrowser).toHaveBeenCalledWith('test.jpg', 'aGVsbG8=', 'image/jpeg', 'jpeg', 'image/png', 'png', 'lossless');
    });

    it('falls back to bridge when input format is only browser-only (no native inputMatch)', async () => {
        vi.mocked(convertViaBrowser).mockResolvedValue([{ fileName: 'out.png', base64Bytes: 'eHl6' }]);

        const req = makeJsonRequest({
            fileName: 'exotic.bsor',
            base64Bytes: 'aGVsbG8=',
            inputMime: 'application/x-bsor', inputExt: 'bsor',
            outputMime: 'image/png', outputExt: 'png',
        });

        const res = await handleConvert(req, [], makeGraph(null));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body[0].fileName).toBe('out.png');
    });

    it('returns 422 when bridge fails for browser-only input format', async () => {
        vi.mocked(convertViaBrowser).mockRejectedValue(new Error('not found'));

        const req = makeJsonRequest({
            fileName: 'exotic.bsor',
            base64Bytes: 'aGVsbG8=',
            inputMime: 'application/x-bsor', inputExt: 'bsor',
            outputMime: 'image/png', outputExt: 'png',
        });

        const res = await handleConvert(req, [], makeGraph(null));
        expect(res.status).toBe(422);
        const body = await res.json();
        expect(body.error).toContain("This conversion isn't available yet.");
        expect(body.error).toContain("francois.prevot@frog.co");
    });

    it('returns 422 when bridge fails for browser-only output format', async () => {
        const inputHandler = makeHandler('InputHandler', [jpegFormat]);
        vi.mocked(convertViaBrowser).mockRejectedValue(new Error('not found'));

        const req = makeJsonRequest({
            fileName: 'test.jpg',
            base64Bytes: 'aGVsbG8=',
            inputMime: 'image/jpeg', inputExt: 'jpeg',
            outputMime: 'model/gltf+json', outputExt: 'gltf',
        });

        const res = await handleConvert(req, [inputHandler], makeGraph(null));
        expect(res.status).toBe(422);
        const body = await res.json();
        expect(body.error).toContain("This conversion isn't available yet.");
        expect(body.error).toContain("francois.prevot@frog.co");
    });

    it('returns 422 when both formats found natively but bridge also fails', async () => {
        const handler = makeHandler('TestHandler', [jpegFormat, pngFormat]);
        vi.mocked(convertViaBrowser).mockRejectedValue(new Error('No conversion path found between image/jpeg and image/png'));

        const req = makeJsonRequest({
            fileName: 'test.jpg',
            base64Bytes: 'aGVsbG8=',
            inputMime: 'image/jpeg', inputExt: 'jpeg',
            outputMime: 'image/png',  outputExt: 'png',
        });

        const res = await handleConvert(req, [handler], makeGraph(null));
        expect(res.status).toBe(422);
        const body = await res.json();
        expect(body.error).toContain("This conversion isn't available yet.");
        expect(body.error).toContain("francois.prevot@frog.co");
    });

    it('returns 400 when required JSON fields are missing', async () => {
        const req = makeJsonRequest({ fileName: 'test.jpg' });
        const res = await handleConvert(req, [], makeGraph(null));
        expect(res.status).toBe(400);
    });

    it.each([[null], [[]], ['text']])('returns 400 for a JSON body that is not an object: %j', async (body) => {
        const res = await handleConvert(makeJsonRequest(body as unknown as object), [], makeGraph(null));
        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/JSON object/);
    });

    it('returns 415 for unsupported content-type', async () => {
        const req = new Request('http://localhost/convert', {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: 'hello',
        });
        const res = await handleConvert(req, [], makeGraph(null));
        expect(res.status).toBe(415);
    });

    it('falls back to bridge when native handler throws during conversion', async () => {
        const handler = makeHandler('TestHandler', [jpegFormat, pngFormat]);
        vi.mocked(handler.doConvert as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('bad data'));
        vi.mocked(convertViaBrowser).mockResolvedValue([{ fileName: 'bridge.png', base64Bytes: 'YWJj' }]);
        const path = [
            { format: jpegFormat, handler },
            { format: pngFormat,  handler },
        ];

        const req = makeJsonRequest({
            fileName: 'test.jpg',
            base64Bytes: Buffer.from('hello').toString('base64'),
            inputMime: 'image/jpeg', inputExt: 'jpeg',
            outputMime: 'image/png',  outputExt: 'png',
        });

        const res = await handleConvert(req, [handler], makeGraph(path));
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body[0].fileName).toBe('bridge.png');
        expect(convertViaBrowser).toHaveBeenCalled();
    });

    it('returns safe copy when native and bridge conversions both fail', async () => {
        const handler = makeHandler('TestHandler', [jpegFormat, pngFormat]);
        vi.mocked(handler.doConvert as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('bad data at file:///tmp/handler.ts:1:1'));
        vi.mocked(convertViaBrowser).mockRejectedValue(new Error('Browser bridge requires a production build. Run `bun run build` first.'));
        const path = [
            { format: jpegFormat, handler },
            { format: pngFormat,  handler },
        ];

        const req = makeJsonRequest({
            fileName: 'test.jpg',
            base64Bytes: Buffer.from('hello').toString('base64'),
            inputMime: 'image/jpeg', inputExt: 'jpeg',
            outputMime: 'image/png',  outputExt: 'png',
        });

        const res = await handleConvert(req, [handler], makeGraph(path));
        expect(res.status).toBe(422);
        const body = await res.json();
        expect(body.error).toContain('Something went wrong while converting this file.');
        expect(body.error).toContain('francois.prevot@frog.co');
        expect(body.error).not.toContain('file:///');
        expect(body.error).not.toContain('bun run build');
    });
});

describe('handleConvert (warnings)', () => {
    beforeEach(() => vi.mocked(convertViaBrowser).mockReset());

    it('returns the warnings in the JSON response, as MCP does', async () => {
        // REST dropped every warning; an agent was not told a PDF was pictures.
        const pptx: FileFormat = { name: 'PPTX', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', extension: 'pptx', from: true, to: false, format: 'pptx', internal: 'pptx' };
        const html: FileFormat = { name: 'HTML', mime: 'text/html', extension: 'html', from: true, to: true, format: 'html', internal: 'html' };
        const pdf: FileFormat = { name: 'PDF', mime: 'application/pdf', extension: 'pdf', from: false, to: true, format: 'pdf', internal: 'pdf' };
        const h = makeHandler('H', [pptx, html, pngFormat, pdf]);
        const path = [{ format: pptx, handler: h }, { format: html, handler: h }, { format: pngFormat, handler: h }, { format: pdf, handler: h }];
        const res = await handleConvert(makeJsonRequest({
            fileName: 'deck.pptx', base64Bytes: 'aGVsbG8=',
            inputMime: pptx.mime, inputExt: 'pptx', outputMime: 'application/pdf', outputExt: 'pdf',
        }), [h], makeGraph(path));
        const body = await res.json();
        expect(body[0].warnings.join(' ')).toMatch(/made of pictures/);
    });
});

describe('handleConvert (multipart mode)', () => {
    it('lists extra files whose names are outside Latin-1', async () => {
        const handler = makeHandler('canvas', [jpegFormat, pngFormat]);
        handler.doConvert = vi.fn().mockResolvedValue([
            { name: '報告_1.png', bytes: new Uint8Array([1]) },
            { name: '報告_2.png', bytes: new Uint8Array([2]) },
        ]);
        const form = new FormData();
        form.append('file', new File([new Uint8Array([0])], '報告.jpeg'));
        form.append('outputMime', 'image/png');
        form.append('outputExt', 'png');
        form.append('quality', 'medium');
        const graph = makeGraph([{ handler, format: jpegFormat }, { handler, format: pngFormat }]);

        const res = await handleConvert(
            new Request('http://localhost/convert', { method: 'POST', body: form }),
            [handler], graph,
        );

        expect(res.status).toBe(200);
        expect(JSON.parse(res.headers.get('X-Extra-Files')!)).toEqual(['報告_2.png']);
    });
});

describe("strict conversion input", () => {
    const valid = {fileName:"test.jpg",base64Bytes:"YWJj",inputMime:"image/jpeg",inputExt:"jpeg",outputMime:"image/png",outputExt:"png"};
    it.each([{fileName:1},{base64Bytes:[1,2,3]},{inputMime:{}},{inputExt:1},{outputMime:[]},{outputExt:{}},{quality:"unknown"},{base64Bytes:"a!bc"}])("rejects malformed %j before graph search", async body => {
        const graph = makeGraph(null);
        expect((await handleConvert(makeJsonRequest({...valid,...body}),[],graph)).status).toBe(400);
        expect(graph.searchPath).not.toHaveBeenCalled();
    });
    it("rejects oversized actual multipart file before graph search", async () => {
        vi.stubEnv("MAX_UPLOAD_MB", (3/1048576).toString());
        try {
            const form = new FormData();
            form.append("file", new File([new Uint8Array(4)],"a.jpg"));
            form.append("outputMime","image/png"); form.append("outputExt","png");
            const graph = makeGraph(null);
            expect((await handleConvert(new Request("http://x",{method:"POST",body:form}),[],graph)).status).toBe(413);
            expect(graph.searchPath).not.toHaveBeenCalled();
        } finally { vi.unstubAllEnvs(); }
    });
});
