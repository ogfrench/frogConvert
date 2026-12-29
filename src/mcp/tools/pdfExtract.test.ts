import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, sep } from 'path';
import { PDFDocument } from 'pdf-lib';
import { registerPdfExtractTool } from './pdfExtract.ts';
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

vi.mock('fs/promises', () => {
    const mocked = { readFile: vi.fn(), writeFile: vi.fn(), mkdir: vi.fn() };
    // Match the FileHandle-based production API while preserving test observations.
    const stat = vi.fn(async () => ({ size: 0, isFile: () => true }));
    const open = vi.fn(async (name: string) => {
        let contents: Uint8Array | undefined;
        let consumed = 0;
        return {
            stat,
            async read(buffer: Buffer, offset: number, length: number) {
                contents ??= await mocked.readFile(name);
                const part = contents!.subarray(consumed, consumed + length);
                buffer.set(part, offset);
                consumed += part.length;
                return { bytesRead: part.length, buffer };
            },
            writeFile: (bytes: Uint8Array) => mocked.writeFile(name, bytes),
            close: async () => {},
        };
    });
    return { ...mocked, stat, open, default: { ...mocked, stat, open } };
});

import { readFile, writeFile, mkdir } from 'fs/promises';

async function makePdf(pageCount: number): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    for (let i = 0; i < pageCount; i++) doc.addPage();
    return new Uint8Array(await doc.save());
}

function makeMockServer(): McpServer {
    return { tool: vi.fn() } as unknown as McpServer;
}

function getCallback(server: McpServer): (args: any) => Promise<any> {
    const call = (server.tool as ReturnType<typeof vi.fn>).mock.calls[0];
    return call[3];
}

function b64(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64');
}

describe('registerPdfExtractTool', () => {
    beforeEach(() => {
        vi.mocked(readFile).mockReset();
        vi.mocked(writeFile).mockReset();
        delete process.env.MAX_UPLOAD_MB;
    });

    it('registers a tool named pdf_extract', () => {
        const server = makeMockServer();
        registerPdfExtractTool(server);
        expect(server.tool).toHaveBeenCalledWith('pdf_extract', expect.any(String), expect.any(Object), expect.any(Function));
    });

    it('extracts one PDF per page when groupAsOne is false', async () => {
        const pdf = await makePdf(5);
        const server = makeMockServer();
        registerPdfExtractTool(server);
        const cb = getCallback(server);

        const result = await cb({
            input: { base64Bytes: b64(pdf), fileName: 'doc.pdf' },
            pageNums: [2, 4],
            groupAsOne: false,
        });

        expect(result.isError).toBeFalsy();
        const parsed = JSON.parse(result.content[0].text);
        expect(parsed).toHaveLength(2);
        expect(parsed[0].fileName).toBe('doc_page_2.pdf');
        expect(parsed[1].fileName).toBe('doc_page_4.pdf');
    });

    it('combines pages into a single PDF when groupAsOne is true', async () => {
        const pdf = await makePdf(5);
        const server = makeMockServer();
        registerPdfExtractTool(server);
        const cb = getCallback(server);

        const result = await cb({
            input: { base64Bytes: b64(pdf), fileName: 'doc.pdf' },
            pageNums: [2, 3, 4],
            groupAsOne: true,
        });

        const parsed = JSON.parse(result.content[0].text);
        expect(parsed).toHaveLength(1);
        const out = await PDFDocument.load(new Uint8Array(Buffer.from(parsed[0].base64Bytes, 'base64')));
        expect(out.getPageCount()).toBe(3);
    });

    it('defaults baseName to input filename stem', async () => {
        const pdf = await makePdf(2);
        const server = makeMockServer();
        registerPdfExtractTool(server);
        const cb = getCallback(server);

        const result = await cb({
            input: { base64Bytes: b64(pdf), fileName: 'report.pdf' },
            pageNums: [1],
            groupAsOne: false,
        });

        const parsed = JSON.parse(result.content[0].text);
        expect(parsed[0].fileName).toBe('report_page_1.pdf');
    });

    it('errors when base64Bytes is provided without fileName', async () => {
        const pdf = await makePdf(1);
        const server = makeMockServer();
        registerPdfExtractTool(server);
        const cb = getCallback(server);

        const result = await cb({
            input: { base64Bytes: b64(pdf) },
            pageNums: [1],
            groupAsOne: false,
        });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toMatch(/fileName required/);
    });

    it('enforces MAX_UPLOAD_MB', async () => {
        process.env.MAX_UPLOAD_MB = '0';
        const pdf = await makePdf(1);
        const server = makeMockServer();
        registerPdfExtractTool(server);
        const cb = getCallback(server);

        const result = await cb({
            input: { base64Bytes: b64(pdf), fileName: 'a.pdf' },
            pageNums: [1],
            groupAsOne: false,
        });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toMatch(/too large/i);
    });

    it('writes to outputDir and returns savedTo paths', async () => {
        const pdf = await makePdf(3);
        vi.mocked(writeFile).mockResolvedValue(undefined);
        const server = makeMockServer();
        registerPdfExtractTool(server);
        const cb = getCallback(server);

        const result = await cb({
            input: { base64Bytes: b64(pdf), fileName: 'doc.pdf' },
            pageNums: [1, 2],
            groupAsOne: false,
            outputDir: '/tmp/out',
        });

        const parsed = JSON.parse(result.content[0].text);
        expect(parsed.savedTo).toHaveLength(2);
        expect(writeFile).toHaveBeenCalledTimes(2);
    });

    it('creates outputDir first, so a folder that does not exist yet is not an error', async () => {
        const pdf = await makePdf(2);
        vi.mocked(writeFile).mockResolvedValue(undefined);
        vi.mocked(mkdir).mockClear();
        const server = makeMockServer();
        registerPdfExtractTool(server);

        await getCallback(server)({
            input: { base64Bytes: b64(pdf), fileName: 'doc.pdf' },
            pageNums: [1],
            groupAsOne: false,
            outputDir: '/tmp/new/out',
        });

        expect(mkdir).toHaveBeenCalledWith(join('/tmp', 'new', 'out'), { recursive: true });
    });
});

describe('pdf_extract, outputDir and the names written into it', () => {
    let sandboxRoot: string;
    beforeEach(() => {
        vi.mocked(writeFile).mockReset();
        delete process.env.FROGCONVERT_SANDBOX_ROOT;
        sandboxRoot = mkdtempSync(join(tmpdir(), 'frogconvert-pdfextract-'));
    });

    afterEach(() => {
        delete process.env.FROGCONVERT_SANDBOX_ROOT;
        rmSync(sandboxRoot, { recursive: true, force: true });
    });

    const extractTo = async (args: Record<string, unknown>) => {
        const src = await makePdf(3);
        const server = makeMockServer();
        registerPdfExtractTool(server);
        return getCallback(server)({
            input: { base64Bytes: b64(src), fileName: 'src.pdf' },
            pageNums: [1],
            groupAsOne: false,
            ...args,
        });
    };

    const written = () => vi.mocked(writeFile).mock.calls.map(c => String(c[0]));

    it('refuses an outputDir outside the sandbox root', async () => {
        process.env.FROGCONVERT_SANDBOX_ROOT = sandboxRoot;
        const result = await extractTo({ outputDir: '/etc/cron.d' });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toMatch(/escapes FROGCONVERT_SANDBOX_ROOT/);
        expect(writeFile).not.toHaveBeenCalled();
    });

    it('keeps a traversing baseName inside outputDir', async () => {
        // The sharper half of this: the escape rides in the *file name*, not
        // the directory, because baseName is caller-supplied and is built into
        // every output name. `/srv/frog/out` is a perfectly legitimate
        // outputDir, so a sandbox check on it alone sees nothing wrong.
        process.env.FROGCONVERT_SANDBOX_ROOT = sandboxRoot;
        const result = await extractTo({
            outputDir: join(sandboxRoot, 'out'),
            baseName: '../../../etc/cron.d/payload',
        });
        expect(result.isError).toBeFalsy();
        for (const path of written()) {
            expect(path.startsWith(join(sandboxRoot, 'out') + sep)).toBe(true);
            expect(path).not.toMatch(/etc\/cron\.d/);
        }
        expect(written()).toEqual([join(sandboxRoot, 'out', 'payload_page_1.pdf')]);
    });

    it('strips a traversing baseName even with no sandbox configured', async () => {
        // The containment check is opt-in; keeping a write inside the directory
        // the caller actually named is not.
        const result = await extractTo({
            outputDir: '/tmp/out',
            baseName: '../../escaped',
        });
        expect(result.isError).toBeFalsy();
        expect(written()).toEqual([join('/tmp', 'out', 'escaped_page_1.pdf')]);
    });

    it('writes an ordinary baseName where it was asked to', async () => {
        const result = await extractTo({ outputDir: '/tmp/out', baseName: 'report' });
        expect(result.isError).toBeFalsy();
        expect(written()).toEqual([join('/tmp', 'out', 'report_page_1.pdf')]);
    });

    it('reports an out-of-range page as a page problem, not a library one', async () => {
        const result = await extractTo({ pageNums: [999] });
        expect(result.isError).toBe(true);
        expect(result.content[0].text).toMatch(/Page 999 does not exist in this PDF, which has 3 pages/);
    });
});
