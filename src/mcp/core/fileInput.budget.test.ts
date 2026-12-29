// @vitest-environment node
import {describe,it,expect,vi,beforeEach} from "vitest";
import {constants} from "node:fs";
import {resolveBatchBytes, resolveBytes, UploadLimitError} from "./fileInput.ts";
const mocks=vi.hoisted(()=>({read:vi.fn(),close:vi.fn(),open:vi.fn(),stat:vi.fn(),fstat:vi.fn()}));
vi.mock("fs/promises",()=>({
    open:mocks.open,
    stat:mocks.stat,
    mkdir:vi.fn(),
}));
const limit = {maxMb:3/1048576,maxBytes:3};
const regular = (size:number) => ({size,isFile:()=>true});
const special = {size:0,isFile:()=>false};
beforeEach(()=>{
    vi.resetAllMocks();
    mocks.stat.mockResolvedValue(regular(2));
    mocks.fstat.mockResolvedValue(regular(2));
    mocks.open.mockResolvedValue({stat:mocks.fstat,read:mocks.read,close:mocks.close});
});
describe("pre-allocation file budget",()=>{
    it("rejects aggregate stat sizes before any file read and closes handles",async()=>{
        await expect(resolveBatchBytes([{filePath:"a.bin"},{filePath:"b.bin"}],limit)).rejects.toBeInstanceOf(UploadLimitError);
        expect(mocks.open).toHaveBeenCalledTimes(2);
        expect(mocks.close).toHaveBeenCalledTimes(2);
        expect(mocks.read).not.toHaveBeenCalled();
    });
    it("rejects a known special path before opening it",async()=>{
        mocks.stat.mockResolvedValue(special);
        await expect(resolveBytes({filePath:"special"},limit)).rejects.toThrow("regular file");
        expect(mocks.open).not.toHaveBeenCalled();
    });
    it("rejects a switched special descriptor after open without reading",async()=>{
        mocks.fstat.mockResolvedValue(special);
        await expect(resolveBytes({filePath:"switched"},limit)).rejects.toThrow("regular file");
        expect(mocks.read).not.toHaveBeenCalled();
        expect(mocks.close).toHaveBeenCalledOnce();
    });
    it("rejects simulated file growth after consuming at most remaining plus one byte",async()=>{
        let actualRead=0;
        mocks.read.mockImplementation(async (buffer:Buffer,offset:number,length:number)=>{
            // A continually growing file with one-byte short reads.
            expect(buffer.length).toBeLessThanOrEqual(4);
            expect(length).toBeGreaterThan(0);
            buffer[offset]=42;
            actualRead++;
            return {bytesRead:1,buffer};
        });
        await expect(resolveBytes({filePath:"growing"},limit)).rejects.toBeInstanceOf(UploadLimitError);
        expect(actualRead).toBe(4);
        expect(mocks.close).toHaveBeenCalledOnce();
    });
    it("accepts exact input budget and EOF after short reads",async()=>{
        let actualRead=0;
        mocks.read.mockImplementation(async (buffer:Buffer,offset:number)=>{
            if(actualRead===3) return {bytesRead:0,buffer};
            buffer[offset]=++actualRead;
            return {bytesRead:1,buffer};
        });
        const r=await resolveBytes({filePath:"small"},limit);
        expect([...r.bytes]).toEqual([1,2,3]);
        expect(mocks.close).toHaveBeenCalledOnce();
    });
    it("handles zero-size regular input and zero budget",async()=>{
        mocks.fstat.mockResolvedValue(regular(0));
        mocks.read.mockResolvedValue({bytesRead:0});
        expect((await resolveBytes({filePath:"empty"},{maxMb:0,maxBytes:0})).bytes.byteLength).toBe(0);
        expect(mocks.read).toHaveBeenCalledWith(expect.any(Buffer),0,1,null);
    });
    it("uses only available nonblocking flag on POSIX",async()=>{
        mocks.read.mockResolvedValue({bytesRead:0});
        await resolveBytes({filePath:"regular"},limit);
        expect(mocks.open).toHaveBeenCalledWith("regular",constants.O_RDONLY | (process.platform !== "win32" ? constants.O_NONBLOCK ?? 0 : 0));
    });
    it.skipIf(process.platform!=="win32").each(["\\\\.\\pipe\\synthetic","\\\\?\\PIPE\\synthetic","\\\\server\\pipe\\synthetic","NUL","COM1.txt","NUL:","COM1:","CONIN$:"])("rejects Windows special namespace before filesystem access: %s",async path=>{
        await expect(resolveBytes({filePath:path},limit)).rejects.toThrow("regular file");
        expect(mocks.stat).not.toHaveBeenCalled();
        expect(mocks.open).not.toHaveBeenCalled();
    });
});
