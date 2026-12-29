// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { getUploadLimit, measureBase64, decodeBase64, UploadLimitError, resolveBatchBytes } from "../mcp/core/fileInput.ts";
import { readJsonBody, readMultipartBody, inputErrorResponse } from "./limitedBody.ts";

afterEach(() => vi.unstubAllEnvs());
const limit = {maxMb: 3 / 1048576, maxBytes: 3};
function streamRequest(contentType: string, claimed: string | undefined) {
    const headers: Record<string,string> = {"content-type": contentType};
    if (claimed !== undefined) headers["content-length"] = claimed;
    const body = new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new Uint8Array(40000)); controller.enqueue(new Uint8Array(40000)); controller.close(); }
    });
    return new Request("http://x", {method:"POST", headers, body, duplex:"half"} as RequestInit);
}
describe("strict input budgets", () => {
    it.each(["NaN", "Infinity", "-1", "", "1e100"])("rejects invalid cap %s", raw => {
        vi.stubEnv("MAX_UPLOAD_MB",raw);
        expect(() => getUploadLimit()).toThrow("Invalid MAX_UPLOAD_MB");
    });
    it.each(["YWJj", "YWJj\n", "YWJj "])("accepts exact 3-byte payload %s", input => {
        expect(Array.from(decodeBase64(input,measureBase64(input,limit)))).toEqual([97,98,99]);
    });
    it("accepts padded, unpadded and URL-safe encoding", () => {
        for (const [encoding, n] of [["YQ==",1],["YQ",1],["_w",1]] as const) {
            expect(decodeBase64(encoding,measureBase64(encoding,limit)).length).toBe(n);
        }
    });
    it.each(["x","a!bc","a=bc","ab="])("rejects malformed %s", input => {
        expect(() => measureBase64(input,limit)).toThrow();
    });
    it("rejects aggregate inline input", async () => {
        await expect(resolveBatchBytes([{base64Bytes:"YWI=",fileName:"a"},{base64Bytes:"YWI=",fileName:"b"}],limit)).rejects.toBeInstanceOf(UploadLimitError);
    });
    it.each([undefined,"1"])("rejects actual over-limit JSON stream with declared length %s", async claimed => {
        try { await readJsonBody(streamRequest("application/json",claimed),limit); throw new Error("accepted"); }
        catch(e) { expect(inputErrorResponse(e)?.status).toBe(413); }
    });
    it("rejects actual over-limit multipart stream", async () => {
        await expect(readMultipartBody(streamRequest("multipart/form-data; boundary=a",undefined),limit)).rejects.toBeInstanceOf(UploadLimitError);
    });
    it("rejects non-object JSON", async () => {
        await expect(readJsonBody(new Request("http://x",{method:"POST",body:"[]"}),limit)).rejects.toThrow("JSON object");
    });
});
