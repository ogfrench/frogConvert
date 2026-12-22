import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { hidePopup, showPopup } from "../components/Popup/Popup.tsx";
import { preparePrintPage } from "./printPage.ts";
import { clearConvertSession } from "../components/persistence/convertPersist.ts";
import { isBrowserHtmlPdfExport, showHtmlPdfExport } from "./htmlPdfExport.tsx";

vi.mock("../components/persistence/convertPersist.ts", () => ({
    clearConvertSession: vi.fn(),
}));
vi.mock("../handlers/svgForeignObject.ts", () => ({
    printableDocument: vi.fn((html: string) => html),
}));
vi.mock("./printPage.ts", () => ({
    preparePrintPage: vi.fn(),
}));
const popup = () => document.getElementById("popup")!;

function file(name = "slides.html"): File {
    return { name, text: async () => "<html><body><h1>Slides</h1></body></html>" } as File;
}

describe("browser HTML PDF route", () => {
    it.each([
        ["html", "pdf", 1, "https:", true],
        ["htm", "pdf", 1, "https:", true],
        ["HTML", "PDF", 1, "http:", true],
        ["html", "pdf", 2, "https:", false],
        ["md", "pdf", 1, "https:", false],
        ["pptx", "pdf", 1, "https:", false],
        ["png", "pdf", 1, "https:", false],
        ["html", "png", 1, "https:", false],
        ["html", "pdf", 1, "app:", false],
    ] as const)("%s to %s, %i file(s), %s uses preflight: %s", (from, to, count, protocol, expected) => {
        expect(isBrowserHtmlPdfExport(from, to, count, protocol)).toBe(expected);
    });
});

describe("HTML PDF export sheet", () => {
    const print = vi.fn();
    const dispose = vi.fn();

    beforeEach(() => {
        print.mockReset();
        dispose.mockReset();
        vi.mocked(clearConvertSession).mockClear();
        vi.mocked(preparePrintPage).mockReset();
        vi.mocked(preparePrintPage).mockResolvedValue({ print, dispose });
    });

    afterEach(hidePopup);

    it("prepares before showing the action and prints only when pressed", async () => {
        await showHtmlPdfExport(file());
        expect(preparePrintPage).toHaveBeenCalledOnce();
        expect(print).not.toHaveBeenCalled();
        const notice = popup().querySelector(".html-pdf-export-notice");
        expect(notice).not.toBeNull();
        expect(notice?.textContent).toContain('choose "Save as PDF" as the printer or destination, then press Save.');
        expect(notice?.textContent).not.toContain('No printer needed.');
        expect(notice?.textContent).not.toMatch(/select and copy text/i);
        expect(popup().textContent).not.toContain("picture-only");
        expect([...popup().querySelectorAll("button")].map(b => b.textContent)).toEqual([
            "Save PDF", "Done",
        ]);
        expect(notice?.textContent).not.toMatch(/native page layout|A4 fallback/i);
        const button = [...popup().querySelectorAll("button")]
            .find(b => b.textContent === "Save PDF");
        expect(button).toBeDefined();
        button!.click();
        expect(print).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(popup().textContent).toContain("Need to try again?"));
        expect(popup().textContent).toContain('Select "Save PDF" to reopen the options.');
        expect(popup().textContent).not.toMatch(/PDF ready|has been saved/i);
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
        expect(clearConvertSession).toHaveBeenCalledOnce();
    });

    it("offers retry without a picture-only downgrade when preparation fails", async () => {
        vi.mocked(preparePrintPage).mockRejectedValueOnce(new Error("Cannot create print iframe"));
        await showHtmlPdfExport(file());
        expect(popup().textContent).toContain("PDF options unavailable");
        expect(popup().textContent).not.toContain("picture-only");
        const button = [...popup().querySelectorAll("button")]
            .find(b => b.textContent === "Try again");
        expect(button).toBeDefined();
        button!.click();
        await vi.waitFor(() => expect(preparePrintPage).toHaveBeenCalledTimes(2));
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
        expect(print).not.toHaveBeenCalled();
        expect(clearConvertSession).toHaveBeenCalledOnce();
    });

    it("offers retry if the browser throws when opening the PDF options", async () => {
        print.mockImplementationOnce(() => { throw new Error("Print blocked"); });
        await showHtmlPdfExport(file());
        [...popup().querySelectorAll("button")]
            .find(b => b.textContent === "Save PDF")!.click();
        expect(popup().textContent).toContain("PDF options unavailable");
        expect(dispose).toHaveBeenCalledOnce();
        [...popup().querySelectorAll("button")]
            .find(b => b.textContent === "Try again")!.click();
        await vi.waitFor(() => expect(preparePrintPage).toHaveBeenCalledTimes(2));
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
        expect(clearConvertSession).toHaveBeenCalledOnce();
    });

    it("prevents duplicate export sheets until the first one closes", async () => {
        await showHtmlPdfExport(file());
        await showHtmlPdfExport(file("other.html"));
        expect(preparePrintPage).toHaveBeenCalledOnce();
        const done = [...popup().querySelectorAll("button")]
            .find(b => b.textContent === "Done")!;
        done.click();
        expect(dispose).toHaveBeenCalledOnce();
        await showHtmlPdfExport(file("other.html"));
        expect(preparePrintPage).toHaveBeenCalledTimes(2);
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
    });

    it("cleans up and allows retry when another component closes the popup", async () => {
        await showHtmlPdfExport(file());
        hidePopup();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(dispose).toHaveBeenCalledOnce();

        await showHtmlPdfExport(file("retry.html"));
        expect(preparePrintPage).toHaveBeenCalledTimes(2);
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
    });

    it("cleans up when another flow replaces the open popup", async () => {
        await showHtmlPdfExport(file());
        showPopup(createElement("aside"));
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(dispose).toHaveBeenCalledOnce();

        await showHtmlPdfExport(file("retry.html"));
        expect(preparePrintPage).toHaveBeenCalledTimes(2);
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
    });

    it("releases the guard when a pending file read is replaced", async () => {
        let finishRead!: (source: string) => void;
        const delayed = new Promise<string>(resolve => { finishRead = resolve; });
        const first = showHtmlPdfExport({ name: "slow.html", text: () => delayed } as File);
        showPopup(createElement("aside"));
        await new Promise(resolve => setTimeout(resolve, 0));

        await showHtmlPdfExport(file("retry.html"));
        expect(preparePrintPage).toHaveBeenCalledOnce();
        finishRead("<html><body>Old file</body></html>");
        await first;
        expect(preparePrintPage).toHaveBeenCalledOnce();
        await showHtmlPdfExport(file("third.html"));
        expect(preparePrintPage).toHaveBeenCalledOnce();
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
    });

    it("disposes a late print frame after its sheet is replaced", async () => {
        let finishPrepare!: (view: { print: typeof print; dispose: typeof dispose }) => void;
        vi.mocked(preparePrintPage).mockImplementationOnce(() =>
            new Promise(resolve => { finishPrepare = resolve; }),
        );
        const first = showHtmlPdfExport(file("slow.html"));
        await vi.waitFor(() => expect(preparePrintPage).toHaveBeenCalledOnce());
        showPopup(createElement("aside"));
        await new Promise(resolve => setTimeout(resolve, 0));
        finishPrepare({ print, dispose });
        await first;
        expect(dispose).toHaveBeenCalledOnce();

        await showHtmlPdfExport(file("retry.html"));
        expect(preparePrintPage).toHaveBeenCalledTimes(2);
        [...popup().querySelectorAll("button")].find(b => b.textContent === "Done")!.click();
    });

    it("closing the sheet disposes the prepared frame", async () => {
        await showHtmlPdfExport(file());
        const button = [...popup().querySelectorAll("button")]
            .find(b => b.textContent === "Done");
        button!.click();
        expect(dispose).toHaveBeenCalledOnce();
    });
});
