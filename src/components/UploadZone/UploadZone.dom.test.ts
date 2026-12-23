/**
 * @vitest-environment jsdom
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { initUploadZone, showFileInUploadZone, resetUploadZone } from "./UploadZone.ts";
import { currentFiles } from "../store/store.ts";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { convertView } from "../ConvertCard/convertView.ts";
import { ConvertSurface } from "../ConvertCard/ConvertSurface.tsx";

const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
/** The parts the assertions below read, looked up afresh each time. */
const ui = {
    get uploadZone() { return find("#upload-zone"); },
    get fileInput() { return find<HTMLInputElement>("#file-input"); },
    get uploadText() { return find("#upload-text"); },
    get uploadHint() { return find("#upload-hint"); },
    get uploadFileInfo() { return find(".upload-file-info"); },
    get uploadFileName() { return find(".upload-file-name"); },
    get uploadLabel() { return find("#upload-label"); },
};
let root: Root;

describe("UploadZone DOM bindings", () => {
    beforeEach(() => {
        document.body.innerHTML = `<div id="card"></div>`;
        convertView.set(convertView.prerendered());
        root = createRoot(document.getElementById("card")!);
        flushSync(() => root.render(createElement(ConvertSurface, { onConvert: () => { } })));

        currentFiles.value = [];
    });

    afterEach(() => {
        flushSync(() => root.unmount());
        document.body.innerHTML = "";
    });

    it("toggles drag-over class on drag events", () => {
        initUploadZone(() => { }, () => { });

        // useFileDrag listens on window and guards on dataTransfer.types
        const makeFileDragEvent = (type: string) => {
            const ev = new Event(type, { bubbles: true });
            Object.defineProperty(ev, "dataTransfer", { value: { types: ["Files"] } });
            return ev;
        };

        flushSync(() => { window.dispatchEvent(makeFileDragEvent("dragenter")); });
        expect(ui.uploadZone.classList.contains("drag-over")).toBe(true);

        flushSync(() => { window.dispatchEvent(makeFileDragEvent("dragleave")); });
        expect(ui.uploadZone.classList.contains("drag-over")).toBe(false);
    });

    describe("showFileInUploadZone display and DOM", () => {
        it("displays files in the zone and updates DOM correctly", () => {
            const fakeFile = new File(["dummy content"], "dummy.png", { type: "image/png" });
            showFileInUploadZone([fakeFile]);

            expect(ui.uploadText.style.display).toBe("none");
            expect(ui.uploadHint.style.display).toBe("none");
            expect(ui.uploadFileName.textContent).toBe("dummy.png");
            expect(ui.uploadLabel.textContent).toBe("");
            expect(ui.uploadFileInfo.classList.contains("visible")).toBe(true);
            expect(ui.uploadZone.classList.contains("has-file")).toBe(true);
        });

        it("shows '{n} files selected' and (+N more) display name for multiple files", () => {
            const fileA = new File(["A"], "a.png", { type: "image/png" });
            const fileB = new File(["B"], "b.png", { type: "image/png" });
            showFileInUploadZone([fileA, fileB]);

            expect(ui.uploadFileName.textContent).toContain("a.png");
            expect(ui.uploadFileName.textContent).toContain("(+1 more)");
            expect(ui.uploadLabel.textContent).toBe("2 files selected");
        });

        it("truncates a long file name in multi-file mode", () => {
            const longName = "a".repeat(30) + ".png";
            const fileLong = new File(["Long"], longName, { type: "image/png" });
            const fileB = new File(["B"], "b.png", { type: "image/png" });
            showFileInUploadZone([fileLong, fileB]);

            expect(ui.uploadFileName.textContent).toContain("...");
            expect(ui.uploadFileName.textContent).toContain("(+1 more)");
        });
    });

    describe("showDetectedFormat", () => {
        // We can test this by importing it and calling it, it mutates ui.uploadLabel
        it("shows 'Ready to convert from FORMAT' for a single file", async () => {
            const { showDetectedFormat } = await import("./UploadZone.ts");
            showDetectedFormat("mp3", 1);
            expect(ui.uploadLabel.textContent).toBe("Ready to convert from MP3");
        });

        it("shows '{n} files ready, converting from FORMAT' for multiple files", async () => {
            const { showDetectedFormat } = await import("./UploadZone.ts");
            showDetectedFormat("png", 3);
            expect(ui.uploadLabel.textContent).toBe("3 files ready, converting from PNG");
        });
    });

    it("resets DOM correctly when resetUploadZone is called", () => {
        const fakeFile = new File(["dummy content"], "dummy.png", { type: "image/png" });
        showFileInUploadZone([fakeFile]);
        resetUploadZone();

        expect(ui.fileInput.value).toBe("");
        expect(ui.uploadText.style.display).toBe("");
        expect(ui.uploadHint.style.display).toBe("");
        expect(ui.uploadFileInfo.classList.contains("visible")).toBe(false);
        expect(ui.uploadFileName.textContent).toBe("");
        expect(ui.uploadZone.classList.contains("has-file")).toBe(false);
        expect(currentFiles.value.length).toBe(0);
    });

    it("opens the picker from the keyboard, but not from the buttons inside the zone", () => {
        const clicked = vi.spyOn(ui.fileInput, "click").mockImplementation(() => { });
        const press = (el: Element) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        press(find("#remove-file-btn"));
        expect(clicked).not.toHaveBeenCalled();
        press(ui.uploadZone);
        expect(clicked).toHaveBeenCalledOnce();
    });

    it("stops listening for drops once it is gone", () => {
        const removed = vi.spyOn(window, "removeEventListener");
        flushSync(() => root.unmount());
        const kinds = removed.mock.calls.map(([kind]) => kind);
        removed.mockRestore();
        for (const kind of ["dragover", "drop", "paste", "dragenter", "dragleave"]) expect(kinds).toContain(kind);
    });
});
