// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Browser, Page } from "puppeteer";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { PDFDocument } from "pdf-lib";
import {
    distBuilt, serveDist, launchBrowser, newTrackedPage, takeModalDownload,
    waitForRegistry, clickByText, inspectPdf, pdfPageTexts, sleep, type DistServer,
} from "../helpers/corpusBrowser.ts";

/**
 * What a user can do, driven through the built app and judged on what results.
 *
 * Written against the imperative UI before the React port so both can be held
 * to the same list. Assertions are on output bytes, visible text, focus and
 * URLs rather than on how a surface is built.
 *
 * Opt-in like the matrix suite: `bun run build && bun run test:parity`.
 */

const RES = path.resolve(__dirname, "../resources");
const requested = process.env.FROG_E2E_PARITY === "1";
const TMP = path.join(os.tmpdir(), "frog-ui-parity");
const A = path.join(TMP, "alpha.pdf");
const B = path.join(TMP, "beta.pdf");

async function markedPdf(file: string, prefix: string, pages: number) {
    const pdf = await PDFDocument.create();
    for (let i = 1; i <= pages; i++) pdf.addPage([300, 400]).drawText(`${prefix}${i}`, { x: 40, y: 200, size: 40 });
    fs.writeFileSync(file, await pdf.save());
}

describe.skipIf(!requested || !distBuilt())("UI parity (opt-in: FROG_E2E_PARITY=1)", () => {
    let server: DistServer;
    let browser: Browser;

    beforeAll(async () => {
        fs.mkdirSync(TMP, { recursive: true });
        await markedPdf(A, "A", 3);
        await markedPdf(B, "B", 2);
        server = await serveDist();
        browser = await launchBrowser();
    }, 120_000);

    afterAll(async () => {
        await browser?.close();
        await server?.close();
        fs.rmSync(TMP, { recursive: true, force: true });
    });

    const focusId = (page: Page) => page.evaluate(() => document.activeElement?.id ?? "");
    const orgBadges = (page: Page) => page.$$eval(".ws-page-card[data-page-idx]", els =>
        els.map(e => e.querySelector(".ws-page-badge")?.textContent?.trim() ?? ""));

    async function openPdf(files: string[], name: string, tool?: "organize" | "watermark") {
        const dir = path.join(TMP, `dl-${name}`);
        const t = await newTrackedPage(browser, dir);
        await t.page.goto(`${server.base}/pdf`, { waitUntil: "networkidle2" });
        const input = await t.page.waitForSelector("#workspace-file-input");
        await input!.uploadFile(...files);
        await t.page.waitForFunction(n => document.querySelectorAll(".ws-file-card[data-file-id]").length === n, {}, files.length);
        if (tool) await t.page.click(`#pdf-tab-${tool}`);
        if (tool === "organize") await t.page.waitForSelector(".ws-page-card[data-page-idx]");
        await sleep(600);
        return { ...t, dir };
    }

    /** Export through the shared result modal and read the page text back. */
    async function exported(page: Page, dir: string) {
        const { files } = await takeModalDownload(page, dir, 120_000);
        expect(files, "Download was pressed and nothing landed").toHaveLength(1);
        const bytes = fs.readFileSync(path.join(dir, files![0].name));
        return { texts: await pdfPageTexts(bytes), shape: await inspectPdf(bytes) };
    }

    async function drag(page: Page, from: string, to: string, edge: "before" | "after") {
        const box = async (sel: string) => (await (await page.$(sel))!.boundingBox())!;
        const a = await box(from);
        const b = await box(to);
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
        await page.mouse.down();
        await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 4, { steps: 4 });
        await page.mouse.move(b.x + b.width * (edge === "after" ? 0.9 : 0.1), b.y + b.height / 2, { steps: 20 });
        await sleep(400);
        await page.mouse.up();
        await sleep(500);
    }

    it("merge: dragging a file changes the order of the exported pages", async () => {
        const { page, dir, violations } = await openPdf([A, B], "merge-drag");
        await drag(page, ".ws-file-card[data-file-id]:nth-of-type(2)", ".ws-file-card[data-file-id]:nth-of-type(1)", "before");
        await clickByText(page, "Merge PDF");
        expect((await exported(page, dir)).texts).toEqual(["B1", "B2", "A1", "A2", "A3"]);
        expect(await violations()).toEqual([]);
        await page.close();
    }, 180_000);

    it("organize: drag, rotate, blank page, delete, undo and redo reach the file", async () => {
        const { page, dir } = await openPdf([A], "organize", "organize");
        const card = (i: number) => `.ws-page-card[data-page-idx="${i}"]`;
        await drag(page, card(0), card(2), "after");
        expect(await orgBadges(page)).toHaveLength(3);

        // Order is now 2, 3, 1. Rotate the first, then remove the second.
        await page.$eval(`${card(0)} .ws-page-rotate`, b => (b as HTMLElement).click());
        await page.$eval(`${card(1)} .ws-page-delete`, b => (b as HTMLElement).click());
        await page.waitForFunction(() => document.querySelectorAll(".ws-page-card[data-page-idx]").length === 2);

        const undoKey = async (key: string) => {
            await page.keyboard.down("Control");
            await page.keyboard.press(key as "z");
            await page.keyboard.up("Control");
            await sleep(300);
        };
        await undoKey("z");
        expect(await orgBadges(page)).toHaveLength(3);
        await undoKey("y");
        expect(await orgBadges(page)).toHaveLength(2);

        await page.$eval('[data-insert-at="end"]', b => (b as HTMLElement).click());
        await page.waitForFunction(() => document.querySelectorAll(".ws-page-card[data-page-idx]").length === 3);

        await clickByText(page, "Export PDF");
        const out = await exported(page, dir);
        expect(out.texts).toEqual(["A2", "A1", ""]);
        expect(out.shape.sizes.map(s => s.rot)).toEqual([90, 0, 0]);
        await page.close();
    }, 180_000);

    it("organize: a page can be selected and moved with the keyboard alone", async () => {
        const { page, dir } = await openPdf([A], "organize-keys", "organize");
        await page.focus('.ws-page-card[data-page-idx="0"]');
        await page.keyboard.press("Space");
        await page.keyboard.press("ArrowDown");
        await sleep(300);
        expect(await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.pageIdx)).toBe("1");
        await clickByText(page, "Export PDF");
        expect((await exported(page, dir)).texts).toEqual(["A2", "A1", "A3"]);
        await page.close();
    }, 180_000);

    it("organize: a page range extracts exactly those pages", async () => {
        const { page, dir } = await openPdf([A], "extract", "organize");
        // Set in one go, as a paste does. Typing it is the known failure below.
        await page.$eval("#ws-range-input-sidebar", el => {
            (el as HTMLInputElement).value = "1, 3";
            el.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await page.waitForFunction(() => [...document.querySelectorAll("#pdf-sidebar button")]
            .some(b => /^Extract 2 pages/.test(b.textContent ?? "")));
        await page.evaluate(() => ([...document.querySelectorAll("#pdf-sidebar button")]
            .find(b => /^Extract/.test(b.textContent ?? "")) as HTMLElement).click());
        await page.waitForFunction(() => [...document.querySelectorAll("#popup button")].length > 0);
        await clickByText(page, "Combined PDF");
        expect((await exported(page, dir)).texts).toEqual(["A1", "A3"]);
        await page.close();
    }, 180_000);

    // Known defect in the imperative UI: every keystroke rebuilds the sidebar,
    // so the field is replaced and focus lands on <body> after one character.
    // Goes red once fixed; make it a plain `it` then.
    it("organize: a page range can be typed", async () => {
        const { page } = await openPdf([A], "range-typing", "organize");
        try {
            await page.focus("#ws-range-input-sidebar");
            await page.keyboard.type("1, 3", { delay: 40 });
            expect(await page.$eval("#ws-range-input-sidebar", e => (e as HTMLInputElement).value)).toBe("1, 3");
        } finally {
            await page.close();
        }
    }, 120_000);

    it("watermark: stamps the chosen pages and only those", async () => {
        const { page, dir, violations } = await openPdf([A], "watermark", "watermark");
        await page.waitForSelector(".ws-wm-text-input", { visible: true });
        await page.click(".ws-wm-text-input", { count: 3 });
        await page.type(".ws-wm-text-input", "SECRET");
        await page.click(".ws-wm-range-input", { count: 3 });
        await page.keyboard.press("Backspace");
        await page.type(".ws-wm-range-input", "2");
        await sleep(300);
        // The canvas has the page's proportions and its box does not.
        expect(await page.$eval(".ws-wm-page-card canvas", c => getComputedStyle(c).objectFit)).toBe("contain");
        await clickByText(page, "Export PDF");
        const { texts } = await exported(page, dir);
        expect(texts.map(t => t.includes("SECRET"))).toEqual([false, true, false]);
        expect(await violations()).toEqual([]);
        await page.close();
    }, 180_000);

    it("tab order: the floating frog comes after the footer links", async () => {
        const { page } = await openPdf([A], "frog-order", "organize");
        expect(await page.evaluate(() => !!(document.querySelector("footer a")!
            .compareDocumentPosition(document.querySelector(".frogsworth-widget")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
        await page.close();
    }, 180_000);

    it("pdf: switching mode and back keeps files, order and tab", async () => {
        const { page } = await openPdf([A], "mode-switch", "organize");
        await page.$eval('.ws-page-card[data-page-idx="0"] .ws-page-delete', b => (b as HTMLElement).click());
        await page.waitForFunction(() => document.querySelectorAll(".ws-page-card[data-page-idx]").length === 2);
        const before = await orgBadges(page);
        const pick = async (mode: string) => {
            await page.click("#app-mode-toggle");
            await page.click(`#app-mode-menu [data-value="${mode}"]`);
            await sleep(500);
        };
        await pick("converter");
        expect(new URL(page.url()).pathname).toBe("/convert");
        await pick("pdf-editor");
        await page.waitForSelector(".ws-page-card[data-page-idx]");
        expect(await orgBadges(page)).toEqual(before);
        await page.close();
    }, 120_000);

    /** Autosave stands down for automated browsers; these two test autosave. */
    async function persistentPage(url: string) {
        const context = await browser.createBrowserContext();
        const page = await context.newPage();
        await page.setViewport({ width: 1280, height: 900 });
        await page.evaluateOnNewDocument(() =>
            Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
        await page.goto(url, { waitUntil: "networkidle2" });
        return { page, context };
    }

    it("pdf: a reload brings back files, page order and tab", async () => {
        const { page, context } = await persistentPage(`${server.base}/pdf`);
        await (await page.waitForSelector("#workspace-file-input"))!.uploadFile(A);
        await page.waitForSelector(".ws-file-card[data-file-id]");
        await page.click("#pdf-tab-organize");
        await page.waitForSelector(".ws-page-card[data-page-idx]");
        await page.$eval('.ws-page-card[data-page-idx="0"] .ws-page-delete', b => (b as HTMLElement).click());
        await page.waitForFunction(() => document.querySelectorAll(".ws-page-card[data-page-idx]").length === 2);
        const before = await orgBadges(page);
        await sleep(2500);
        await page.reload({ waitUntil: "networkidle2" });
        await page.waitForSelector(".ws-page-card[data-page-idx]", { timeout: 30_000 });
        expect(await orgBadges(page)).toEqual(before);
        expect(await page.$eval("#pdf-tab-organize", e => e.getAttribute("aria-selected"))).toBe("true");
        await context.close();
    }, 120_000);

    it("convert: a reload brings back the file and the chosen format", async () => {
        const { page, context } = await persistentPage(`${server.base}/convert`);
        await waitForRegistry(page);
        await (await page.$("#file-input") as unknown as { uploadFile(p: string): Promise<void> })
            .uploadFile(path.join(RES, "colors_50x50.png"));
        await page.waitForSelector("#format-selector", { visible: true });
        await page.click("#format-selector");
        await page.waitForSelector("#format-modal.open");
        await page.type("#format-search", "webp");
        await sleep(400);
        await page.evaluate(() => ([...document.querySelectorAll<HTMLElement>(".format-option")]
            .find(o => /^WEBP/i.test(o.textContent?.trim() ?? "")))?.click());
        await sleep(2500);
        await page.reload({ waitUntil: "networkidle2" });
        await page.waitForFunction(() =>
            /webp/i.test(document.querySelector("#format-selector")?.textContent ?? "")
            && /colors_50x50/.test(document.querySelector("#upload-zone")?.textContent ?? ""), { timeout: 60_000 });
        await context.close();
    }, 180_000);

    it("convert: Stop keeps the finished files and the next conversion still works", async () => {
        const dir = path.join(TMP, "dl-stop");
        const { page } = await newTrackedPage(browser, dir);
        await page.goto(`${server.base}/convert`, { waitUntil: "networkidle2" });
        await waitForRegistry(page);
        const clips = [1, 2, 3, 4].map(i => {
            const f = path.join(TMP, `clip${i}.mp4`);
            fs.copyFileSync(path.join(RES, "doom.mp4"), f);
            return f;
        });
        const upload = async (files: string[]) =>
            (await page.$("#file-input") as unknown as { uploadFile(...p: string[]): Promise<void> }).uploadFile(...files);
        const pickFormat = async (name: string) => {
            await page.waitForSelector("#format-selector", { visible: true });
            await page.click("#format-selector");
            await page.waitForSelector("#format-modal.open");
            await sleep(500);
            await page.evaluate(n => ([...document.querySelectorAll<HTMLElement>(".format-option")]
                .find(o => new RegExp(`^${n}\\b`, "i").test(o.textContent?.trim() ?? "")))?.click(), name);
            await sleep(500);
        };
        await upload(clips);
        await pickFormat("webm");
        await page.click("#convert-button");
        await page.waitForFunction(() => {
            const b = document.querySelector<HTMLButtonElement>("#cancel-conversion-btn");
            return !!b && !b.disabled && /Converting file 2 of 4/.test(document.querySelector("#popup")?.textContent ?? "");
        }, { timeout: 120_000 });
        await page.click("#cancel-conversion-btn");
        await page.waitForFunction(() => /stopped/i.test(document.querySelector("#popup h2")?.textContent ?? ""), { timeout: 120_000 });
        expect(await page.$eval("#popup", e => e.textContent)).toMatch(/[1-3] files? (was|were) successfully converted before stopping/);
        expect(await page.$("#cancel-conversion-btn")).toBeNull();
        await page.keyboard.press("Escape");
        // The backdrop fades out and takes clicks until it has gone.
        await page.waitForFunction(() => {
            const r = document.querySelector("#convert-button")!.getBoundingClientRect();
            return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.id === "convert-button";
        });

        await page.click("#convert-button");
        // The closed dialog keeps its old Download button until this run repaints it.
        await page.waitForFunction(() => /Converting file/.test(document.querySelector("#popup")?.textContent ?? ""), { timeout: 60_000 });
        const { files, modalText } = await takeModalDownload(page, dir, 240_000);
        expect(files, modalText).toHaveLength(1);
        expect(files![0].name).toMatch(/\.zip$/);
        await page.close();
    }, 600_000);

    it("dialogs: Escape closes the format picker and focus goes back where it was", async () => {
        const { page } = await newTrackedPage(browser);
        await page.goto(`${server.base}/convert`, { waitUntil: "networkidle2" });
        await waitForRegistry(page);
        await (await page.$("#file-input") as unknown as { uploadFile(p: string): Promise<void> })
            .uploadFile(path.join(RES, "colors_50x50.png"));
        await page.waitForSelector("#format-selector", { visible: true });
        await page.focus("#format-selector");
        await page.keyboard.press("Enter");
        await page.waitForSelector("#format-modal.open");
        await page.waitForFunction(() => document.activeElement?.id === "format-search");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector("#format-modal.open"));
        await page.waitForFunction(() => document.activeElement?.id === "format-selector", { timeout: 3000 });
        expect(await page.evaluate(() => document.documentElement.classList.contains("scroll-lock"))).toBe(false);
        await page.close();
    }, 120_000);

    it("dialogs: Tab stays inside the open format picker", async () => {
        const { page } = await newTrackedPage(browser);
        try {
            await page.goto(`${server.base}/convert`, { waitUntil: "networkidle2" });
            await waitForRegistry(page);
            await (await page.$("#file-input") as unknown as { uploadFile(p: string): Promise<void> })
                .uploadFile(path.join(RES, "colors_50x50.png"));
            await page.waitForSelector("#format-selector", { visible: true });
            await page.click("#format-selector");
            await page.waitForFunction(() => document.activeElement?.id === "format-search");
            for (let i = 0; i < 40; i++) {
                await page.keyboard.press("Tab");
                expect(await page.evaluate(() => !!document.activeElement?.closest("#format-modal"))).toBe(true);
            }
        } finally {
            await page.close();
        }
    }, 120_000);

    // The CSS arrives as several files; the wrong layer order lets Tailwind's
    // defaults replace the app's own font and type scale.
    it("styles: the app's design tokens win over Tailwind's defaults", async () => {
        const { page } = await newTrackedPage(browser);
        try {
            for (const route of ["/convert", "/compress", "/pdf", "/docs/index.html"]) {
                await page.goto(`${server.base}${route}`, { waitUntil: "networkidle2" });
                const tokens = await page.evaluate(() => {
                    const css = getComputedStyle(document.documentElement);
                    return [css.getPropertyValue("--font-sans"), css.getPropertyValue("--text-sm").trim()];
                });
                expect(tokens[0], route).toContain("IBM Plex Sans Variable");
                expect(tokens[1], route).toBe(".75rem");
            }
        } finally {
            await page.close();
        }
    }, 120_000);

    it("navigation: mode menu, URL, back button and deep links agree", async () => {
        const { page, logs, violations } = await newTrackedPage(browser);
        await page.goto(`${server.base}/convert`, { waitUntil: "networkidle2" });
        const visible = () => page.evaluate(() => ["convert-card", "pdf-workspace", "compress-workspace"]
            .filter(id => { const e = document.getElementById(id); return !!e && e.offsetParent !== null; }));
        expect(await visible()).toEqual(["convert-card"]);
        await page.focus("#app-mode-toggle");
        await page.keyboard.press("Enter");
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => location.pathname === "/pdf");
        expect(await visible()).toEqual(["pdf-workspace"]);
        // The menu hands focus back a tick after the address changes.
        await page.waitForFunction(() => document.activeElement?.id === "app-mode-toggle");
        await page.goBack();
        await page.waitForFunction(() => location.pathname === "/convert");
        await sleep(300);
        expect(await visible()).toEqual(["convert-card"]);
        await page.goto(`${server.base}/compress`, { waitUntil: "networkidle2" });
        expect(await visible()).toEqual(["compress-workspace"]);
        expect(await violations()).toEqual([]);
        expect(logs.filter(l => l.type === "pageerror")).toEqual([]);
        await page.close();
    }, 120_000);

    it("theme: the choice survives a reload with no flash of the other one", async () => {
        const { page } = await newTrackedPage(browser);
        await page.goto(`${server.base}/convert`, { waitUntil: "networkidle2" });
        const dark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
        const first = await dark();
        await page.click("#theme-toggle");
        expect(await dark()).toBe(!first);
        await page.goto(`${server.base}/convert`, { waitUntil: "domcontentloaded" });
        expect(await dark()).toBe(!first);
        await page.close();
    }, 60_000);

    it("phone: the PDF options sheet opens, takes focus and closes on Escape", async () => {
        const { page } = await newTrackedPage(browser);
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await page.goto(`${server.base}/pdf`, { waitUntil: "networkidle2" });
        await (await page.waitForSelector("#workspace-file-input"))!.uploadFile(A);
        await page.waitForSelector(".ws-file-card[data-file-id]");
        await page.tap("#pdf-tab-organize");
        await page.waitForSelector(".ws-toolbar-icon", { visible: true });
        await page.tap(".ws-toolbar-icon");
        await page.waitForSelector(".ws-tray.ws-tray-open");
        expect(await page.evaluate(() => !!document.activeElement?.closest(".ws-tray"))).toBe(true);
        expect(await page.evaluate(() => document.documentElement.classList.contains("scroll-lock"))).toBe(true);
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector(".ws-tray.ws-tray-open"));
        expect(await page.evaluate(() => document.activeElement?.classList.contains("ws-toolbar-icon"))).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.close();
    }, 120_000);

    /** Each surface keeps its own buttons in the document, so click the one on screen. */
    async function clickShown(page: Page, selector: string) {
        await page.waitForFunction(s => [...document.querySelectorAll(s)].some(e => e.checkVisibility()), {}, selector);
        for (const el of await page.$$(selector)) if (await el.isVisible()) return el.click();
    }

    /** Names of the File objects the page can still reach, after forced collection. */
    async function liveFiles(page: Page): Promise<string[]> {
        const cdp = await page.createCDPSession();
        await cdp.send("HeapProfiler.collectGarbage");
        const proto = await cdp.send("Runtime.evaluate", { expression: "File.prototype" });
        const found = await cdp.send("Runtime.queryObjects", { prototypeObjectId: proto.result.objectId! });
        const names = await cdp.send("Runtime.callFunctionOn", {
            objectId: found.objects.objectId,
            functionDeclaration: "function () { return this.filter(f => f !== File.prototype).map(f => f.name); }",
            returnByValue: true,
        });
        await cdp.detach();
        return names.result.value as string[];
    }

    for (const [route, input] of [["convert", "#file-input"], ["compress", "#compress-file-input"]]) {
        for (const how of ["the card", "the file manager"]) {
            it(`${route}: files cleared from ${how} are released`, async () => {
                // Its own profile: a session saved by an earlier case would open a resume prompt.
                const context = await browser.createBrowserContext();
                const page = await context.newPage();
                await page.setViewport({ width: 1280, height: 800 }); // the card's Clear is desktop only
                await page.goto(`${server.base}/${route}`, { waitUntil: "networkidle2" });
                const png = path.join(RES, "colors_50x50.png");
                await (await page.waitForSelector(input))!.uploadFile(png);
                await page.waitForSelector('[aria-label="Clear all files"]');
                expect(await liveFiles(page)).not.toHaveLength(0);
                await sleep(600);
                if (how === "the card") await clickShown(page, '[aria-label="Clear all files"]');
                else {
                    await clickShown(page, '[aria-label="Manage files"]');
                    await clickShown(page, "#files-remove-all");
                }
                await sleep(1500);
                expect(await liveFiles(page)).toEqual([]);
                await context.close();
            }, 60_000);
        }
    }
});
