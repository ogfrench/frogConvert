// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { onCompressPick, takePicked } from "./compressPicker.ts";

describe("compress picker", () => {
    it("keeps a pick made before the workspace has loaded", () => {
        const file = new File(["x"], "early.png");
        takePicked({ files: [file], value: "" } as unknown as HTMLInputElement);
        const got: File[][] = [];
        onCompressPick(files => got.push(files));
        expect(got).toEqual([[file]]);
    });
});
