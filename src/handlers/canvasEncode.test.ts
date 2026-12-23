import { describe, expect, it } from "vitest";
import { canvasEncode } from "./canvasEncode.ts";
import { UnsupportedOutputError } from "../core/FormatHandler/UnsupportedOutputError.ts";

/** A canvas that answers every request with `type`, as WebKit answers WebP with a PNG. */
const answering = (type: string) => ({
    toBlob: (done: (b: Blob) => void) => done(new Blob([new Uint8Array([7])], { type })),
}) as unknown as HTMLCanvasElement;

describe("canvasEncode", () => {
    it("returns the bytes of the requested type", async () => {
        expect([...await canvasEncode(answering("image/webp"), "image/webp")]).toEqual([7]);
    });

    it("refuses a PNG handed back for a WebP request", async () => {
        await expect(canvasEncode(answering("image/png"), "image/webp")).rejects.toBeInstanceOf(UnsupportedOutputError);
    });
});
