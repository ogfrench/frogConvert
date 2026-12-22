import normalizeMimeType from "../core/utils/normalizeMimeType.ts";
import { downloadFile, downloadAsZip, timestampForFilename } from "./download.ts";
import { isSafari } from "../tools/pdfThumbnails.ts";
import type { FileData, ConvertPathNode, Notice } from "../core/FormatHandler/FormatHandler.ts";
import { celebrateOnPopup } from "../effects/Confetti/Confetti.ts";
import {
    ui,
    currentFiles,
    selectedFromIndex,
    selectedToIndex,
    allOptionsRef,
    CATEGORY_LABELS,
    convertQuality,
} from "../components/store/store.ts";
import {
    hidePopup,
    showAlertPopup,
    showPopup,
} from "../components/Popup/Popup.tsx";
import {
    isCancelled,
    resetCancellation,
    showConversionInProgress,
    setCanHardCancel,
    setCurrentFileProgress,
    setActiveConversionMode,
    completeCancellation,
    showPartialDownloadPopup,
    showEnginesLoadingPopup,
    ensureCancelButton,
    removeCancelButton,
    setCancelEnabled,
    modeCopy,
} from "./cancellation.ts";
import { createElement } from "react";
import { ConvertResultDialog, type NoticeCard } from "./ConvertDialogs.tsx";
import { clearConvertSession } from "../components/persistence/convertPersist.ts";
import { shortenFileName, ensureMinDuration, formatBytes } from "../components/utils/index.ts";
import { toUserErrorInfo } from "../core/userText/userErrors.ts";
import { showConversionFailedPopup, showConversionNotFoundPopup, showNothingToConvertPopup, showUnexpectedFailurePopup } from "./failurePopups.tsx";
import { conversionResultText } from "./resultText.tsx";
import { runConversion, type AppliedQuality, type RunView } from "./runConversion.ts";
import { startConversionStatus, statusRows } from "./progressStatus.ts";
import { PRINT_ACTION_LABEL } from "../core/userText/routeQuality.ts";
import { isBrowserHtmlPdfExport, showHtmlPdfExport } from "./htmlPdfExport.tsx";
import { dismissToast } from "../components/Toast/Toast.tsx";
import { isOfficePdfConversion, prepareOfficePdfConversion } from "../components/FormatModal/FormatModal.ts";
import { directOfficePath } from "./officeRoute.ts";
// --- Helpers ---

const waitForPaint = () => new Promise<void>(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
);

let isConverting = false;
export const getIsConverting = () => isConverting;

let _convertingTitle = "Converting...";

/** Called once after a conversion completes, then cleared. Used to defer work that is unsafe to run mid-conversion. */
let onConversionEnd: (() => void) | null = null;
export function setOnConversionEnd(fn: (() => void) | null) {
    onConversionEnd = fn;
}

// --- Format matching ---

// Moved to core/FormatHandler/detectFormat.ts so surfaces can detect a file's
// format without importing this module. Re-exported for existing callers.
export { findMatchingFormat } from "../core/FormatHandler/detectFormat.ts";

// --- Download & converted-file tracking ---

let lastConvertedFiles: { name: string; bytes: Uint8Array }[] = [];

export function setLastConvertedFiles(files: { name: string; bytes: Uint8Array }[]) {
    lastConvertedFiles = files;
}

async function downloadAllConvertedFiles() {
    if (lastConvertedFiles.length > 1) {
        await downloadAsZip(lastConvertedFiles, `frogConvert-${timestampForFilename()}.zip`);
    } else {
        for (const file of lastConvertedFiles) {
            downloadFile(file.bytes, file.name);
        }
    }
}

// --- Progress screens ---

/** The dialog a run reports into. `startedAt` is wall-clock, for the elapsed counter. */
function conversionView(startedAt: number): RunView {
    const warming = () => showConversionInProgress(
        statusRows({ main: "Warming up the engines...", subtitle: `finding the best ${modeCopy().routeLabel}` }),
        _convertingTitle,
        "idle",
    );
    return {
        searching: warming,
        preparing: (output) => {
            const cat = Array.isArray(output.category) ? output.category[0] : output.category;
            const label = (cat && CATEGORY_LABELS[cat]) ? CATEGORY_LABELS[cat].toLowerCase() : "file";
            showConversionInProgress(
                statusRows({
                    // Same wording as the Compress surface: this fires before
                    // `init()`, and engines differ on whether they download there.
                    main: `Getting the ${label} ${modeCopy().toolLabel} ready...`,
                    subtitle: "first run only, this can take a moment",
                }),
                _convertingTitle,
                "idle",
            );
        },
        fileStarted: ({ number, total, path }) => {
            setCurrentFileProgress(number, total);
            // One handle per file, one clock for the batch.
            const status = startConversionStatus({
                main: `Converting file ${number} of ${total}...`,
                subtitle: path.map(n => n.format.format).join(" → "),
                title: _convertingTitle,
                startedAt,
            });
            // The whole event: `ratio` is the only progress some engines report.
            return { progress: (p) => status.update(p), done: () => status.cancel() };
        },
        hopStarted: ensureCancelButton,
        routeChosen: setCanHardCancel,
        // No cancel during the warm-up of a retry search either.
        retrying: () => setCancelEnabled(false),
    };
}

const usesSafariBrokenPdfHandler = (path: ConvertPathNode[]) =>
    isSafari() && path.some(n => n.handler?.name === "pdftoimg" || n.handler?.name === "pdftotxt");

// --- Main convert action ---

export function initConvertButton() {
    ui.convertButton.onclick = async () => {
        // Keep the existing conversion graph for every route except a single
        // HTML -> PDF file in a browser. A PDF with selectable text uses native
        // printing from a prepared, isolated document.
        if (isConverting) return;
        const from = selectedFromIndex.value === null ? null : allOptionsRef.value[selectedFromIndex.value]?.format;
        const to = selectedToIndex.value === null ? null : allOptionsRef.value[selectedToIndex.value]?.format;
        if (from && to
            && window.traversionGraph.nodeCount > 0
            && isBrowserHtmlPdfExport(from.extension, to.extension, currentFiles.value.length, location.protocol)) {
            void showHtmlPdfExport(currentFiles.value[0]);
            return;
        }
        isConverting = true;

        let allOutputFiles: FileData[] = [];
        let degradedRoute = false;
        let appliedQuality: AppliedQuality = { applied: null, applicable: true };

        try {
            const inputFiles = currentFiles.value;
            const fileCount = inputFiles.length;

            if (fileCount === 0) {
                showAlertPopup("No files yet", "Drop files here or click the drop zone to pick some.");
                return;
            }

            if (selectedFromIndex.value === null) {
                showAlertPopup("Format not recognised", `Couldn't figure out ${fileCount > 1 ? "these files'" : "this file's"} format. Try a different file?`);
                return;
            }
            if (selectedToIndex.value === null) {
                showAlertPopup("Choose a format", "Select a target format from the dropdown before converting.");
                return;
            }

            if (window.traversionGraph.nodeCount === 0) {
                showEnginesLoadingPopup(() => ui.convertButton.click());
                return;
            }

            const conversionStartTime = performance.now();
            /**
             * The same moment on the wall clock, for the elapsed counter.
             *
             * Deliberately not `conversionStartTime`: that is
             * `performance.now()`, which counts from page load, and the status
             * handle measures against `Date.now()`. Subtracting one from the
             * other yields the epoch itself - a counter reading tens of
             * millions of minutes. The two exist side by side because they
             * answer different questions: `performance.now()` is the monotonic
             * basis `ensureMinDuration` needs, and this is the one the user is
             * shown.
             */
            const conversionClockStart = Date.now();
            resetCancellation();

            const inputOption = allOptionsRef.value[selectedFromIndex.value];
            const outputOption = allOptionsRef.value[selectedToIndex.value];

            const inputFormat = inputOption.format;
            const outputFormat = outputOption.format;

            const officePreparation = await prepareOfficePdfConversion(inputFormat.extension, outputFormat.extension);
            if (officePreparation === "blocked") return;
            const requireOfficeRoute = officePreparation === "ready"
                && isOfficePdfConversion(inputFormat.extension, outputFormat.extension);

            const isSameFormatPick = inputFormat.mime === outputFormat.mime
                && inputFormat.format === outputFormat.format;

            _convertingTitle = `Converting your ${fileCount > 1 ? "files" : "file"}`;

            setActiveConversionMode("convert");

            await waitForPaint();

            const startupStartTime = performance.now();
            showConversionInProgress(
                statusRows({
                    main: `Reading your ${fileCount > 1 ? "files" : "file"}...`,
                    subtitle: "getting ready to convert",
                }),
                _convertingTitle,
                "idle",
            );
            // Mounted here, before anything else paints, and kept for the whole
            // run. The footer is ~110px of modal; adding it three phases in used
            // to shove the box down under whatever the user was reading. Cancel
            // isn't offered during warm-up, so it goes up disabled - the button
            // holds its space and `ensureCancelButton` enables it once the
            // conversion loop can honour it.
            ensureCancelButton();
            setCancelEnabled(false);
            await waitForPaint();

            const inputFileData: FileData[] = [];
            // Files picked with input format === output format. These are
            // passed through untouched - see the loop below that pushes them
            // straight into the outputs. Recompressing in place is the Compress
            // surface's job, and the format modal signposts it.
            //
            // (This comment used to claim they were "compressed inline by the
            // same-format dispatcher", which stopped being true when the
            // easter egg was stripped and directly contradicted the comment 25
            // lines down.)
            const sameFormatRaw: { name: string; bytes: Uint8Array }[] = [];

            for (const inputFile of inputFiles) {
                if (isCancelled) return;
                const inputBuffer = await inputFile.arrayBuffer();
                if (isCancelled) return;
                const inputBytes = new Uint8Array(inputBuffer);
                if (isSameFormatPick) {
                    sameFormatRaw.push({ name: inputFile.name, bytes: inputBytes });
                } else {
                    inputFileData.push({ name: inputFile.name, bytes: inputBytes });
                }
            }

            // Enforce minimum startup/warming-up phase duration (includes file reading time)
            await ensureMinDuration(startupStartTime, 1200);

            // Same-format picks convert nothing, so they pass straight
            // through. Recompressing in place lives on the Compress surface.
            allOutputFiles = [...sameFormatRaw];

            if (isCancelled) return;

            // Same-format batch: nothing to convert, so there is no path to
            // find. Hand back the originals.
            if (inputFileData.length === 0) {
                await ensureMinDuration(conversionStartTime);
                const fmt = outputFormat.format.toUpperCase();
                showNothingToConvertPopup(fmt, fileCount, shortenFileName(inputFiles[0].name, 32));
                if (fileCount === 1) {
                    downloadFile(allOutputFiles[0].bytes, allOutputFiles[0].name);
                } else {
                    await downloadAsZip(allOutputFiles, `original-files-${timestampForFilename()}.zip`);
                }
                return;
            }

            await waitForPaint();

            ensureCancelButton();

            const conversionLoopStartTime = performance.now();
            const run = await runConversion({
                files: inputFileData,
                batchSize: fileCount,
                from: inputOption,
                to: outputOption,
                quality: convertQuality.value,
                // The engine was asked for and is ready: go to it directly
                // rather than trusting route costs (see officeRoute.ts).
                path: requireOfficeRoute ? directOfficePath(inputOption, allOptionsRef.value) : null,
                requiredHandler: requireOfficeRoute ? "libreoffice" : undefined,
                rejects: usesSafariBrokenPdfHandler,
                into: allOutputFiles,
            }, {
                graph: window.traversionGraph,
                formats: window.supportedFormatCache,
                view: conversionView(conversionClockStart),
                isCancelled: () => isCancelled,
                minDuration: ensureMinDuration,
                paint: waitForPaint,
            });
            appliedQuality = run.quality;

            const fromLabel = inputFormat.format.toUpperCase();
            const toLabel = outputFormat.format.toUpperCase();
            const { outcome } = run;
            if (outcome.kind !== "converted") {
                if (outcome.kind === "cancelled") return;
                removeCancelButton();
                switch (outcome.kind) {
                    case "notFound":
                        showConversionNotFoundPopup(fromLabel, toLabel);
                        break;
                    case "failed":
                        showConversionFailedPopup(fromLabel, toLabel, outcome.error);
                        break;
                    case "requiredRouteMissing":
                        showAlertPopup("High-quality PDF unavailable", "The Office engine isn't on the selected conversion route. The file was not converted, so no slide layouts were lost.");
                        break;
                    case "requiredRouteFailed":
                        if (outcome.error) showConversionFailedPopup(fromLabel, toLabel, outcome.error);
                        else showAlertPopup("Office conversion failed", "The Office engine could not finish. No limited-quality PDF was substituted.");
                        break;
                    case "rejected":
                        showAlertPopup(
                            "PDF conversion on Safari",
                            "PDF conversion has limited support on Safari due to browser restrictions. For best results, use Chrome or Firefox.",
                        );
                        break;
                }
                // Nothing partial is offered after a failure.
                allOutputFiles = [];
                return;
            }
            degradedRoute = outcome.degraded;

            // Enforce minimum duration for the conversion loop
            await ensureMinDuration(conversionLoopStartTime, 1200);

            if (isCancelled) return;

            setLastConvertedFiles(allOutputFiles);

            if (allOutputFiles.length > 1) {
                const packingStartTime = performance.now();
                setCancelEnabled(false);
                showConversionInProgress(
                    statusRows({ main: "Creating a ZIP folder", subtitle: "packing your files" }),
                    "Packing your files",
                );
                await waitForPaint();

                // Enforce minimum duration for packing phase
                await ensureMinDuration(packingStartTime, 1200);
            }

            await ensureMinDuration(conversionStartTime);

            if (isCancelled) return;

            const isBatch = allOutputFiles.length > 1;
            // Title follows user intent (_activeMode), not byte shrinkage. A
            // cross-format convert that happens to shrink shouldn't rename
            // itself "File compressed!" on the success popup.
            // A result the route degraded (a document drawn as pictures, or
            // reduced to its text) is not one to celebrate: the notice below
            // says what was lost, and a party popper above it says otherwise.
            const successTitle = degradedRoute
                ? (isBatch ? "Files converted, with limits" : "File converted, with limits")
                : isBatch ? modeCopy().successTitleBatch : modeCopy().successTitleSingle;
            const resultText = conversionResultText({
                fileCount,
                outCount: allOutputFiles.length,
                firstInputName: inputFiles[0].name,
                format: outputFormat.format.toUpperCase(),
                verb: modeCopy().verb,
                applied: appliedQuality.applied,
                requested: convertQuality.value,
                qualityApplies: appliedQuality.applicable,
            });

            // Structured notices take priority; `warnings` strings already
            // covered by a notice body are skipped. Two passes so the order
            // that files emit notices vs warnings doesn't leak through.
            // Body-only dedup is enough since every body carries the
            // specific numbers that make it effectively unique.
            const noticeMap = new Map<string, { notice: Notice; files: string[] }>();
            for (const f of allOutputFiles) {
                for (const n of (f.notices ?? [])) {
                    const existing = noticeMap.get(n.body);
                    if (existing) existing.files.push(f.name);
                    else noticeMap.set(n.body, { notice: n, files: [f.name] });
                }
            }
            const legacyWarnings = new Map<string, string[]>();
            for (const f of allOutputFiles) {
                for (const w of (f.warnings ?? [])) {
                    if (noticeMap.has(w)) continue;
                    const existing = legacyWarnings.get(w);
                    if (existing) existing.push(f.name);
                    else legacyWarnings.set(w, [f.name]);
                }
            }

            const scopeOf = (files: string[]) => {
                if (allOutputFiles.length <= 1) return "";
                if (files.length === allOutputFiles.length) return ` (all ${files.length} files)`;
                return files.length > 1 ? ` (${files.length} files)` : ` (${shortenFileName(files[0], 32)})`;
            };

            // HTML drawn as a picture PDF: offer the browser's own PDF printer
            // for real text, on the card that says the text was lost. One
            // file only; a print dialog per file in a batch is not an offer.
            const printable = allOutputFiles.length === 1 ? allOutputFiles[0].printableHtml : undefined;
            const notices: NoticeCard[] = [...noticeMap.values()].map(({ notice, files }) => ({
                title: notice.title,
                body: notice.body,
                scope: scopeOf(files),
                action: notice.action,
                print: printable && notice.body.includes(PRINT_ACTION_LABEL)
                    ? { html: printable, title: allOutputFiles[0].name.replace(/\.pdf$/i, ""), label: PRINT_ACTION_LABEL }
                    : undefined,
            }));
            for (const [body, files] of legacyWarnings) notices.push({ title: null, body, scope: scopeOf(files) });

            showPopup(createElement(ConvertResultDialog, {
                title: successTitle,
                message: resultText,
                notices,
                // Names the result rather than the gesture: nothing has been
                // downloaded yet.
                downloadLabel: allOutputFiles.length > 1
                    ? `Download ${allOutputFiles.length} files (.zip)`
                    : "Download",
                onDownload: () => downloadAllConvertedFiles(),
                onDone: () => hidePopup(),
            }));
            // Privacy: the conversion succeeded and the user is downloading
            // their output. Drop the persisted session (manifest + raw input
            // bytes in IndexedDB) so reopening the tab doesn't ghost-restore
            // a finished conversion or leave file bytes on disk for a week.
            clearConvertSession();
            // Show confetti faster for immediate celebration. Confetti is
            // popup-anchored, so skip it if the user already dismissed.
            if (!degradedRoute) celebrateOnPopup(document.getElementById("popup"));
            // The pre-convert warning toast (touch UIs) repeats what the
            // result's notice now says, and sat over its Download button.
            dismissToast();

            // Deliberately no automatic download.
            //
            // A file arriving in Downloads without being asked for is a
            // decision made on the user's behalf, in the one place they can
            // still say no: a conversion they got wrong, a level they want to
            // change, a batch they only wanted to look at. The button below
            // names exactly what it will produce, so pressing it is the whole
            // transaction and nothing happens before it.
        } catch (e) {
            if (isCancelled) return;
            console.error(e);
            const detail = toUserErrorInfo(e).message || "Something went wrong while converting this file.";
            showUnexpectedFailurePopup(detail);
        } finally {
            // Split cleanup and state-reset: anything in the cleanup block can
            // throw (completeCancellation awaits UI animations; user callbacks
            // can throw), but `isConverting = false` MUST run or the whole app
            // freezes in "Converting…" state with no path back.
            try {
                // Every entry here is a real conversion output, so a cancelled
                // run offers all of the ones that finished.
                //
                // This used to branch on compression mode and filter by
                // `originalBytes`, a field nothing in the codebase has ever
                // set - so the filter always emptied the list. It never fired
                // because Compress does not run through this handler at all
                // (it has its own loop and its own results card, and is the
                // only caller of `setActiveConversionMode("compress")`). Two
                // dead paths keyed on a dead field.
                const meaningfulFiles = allOutputFiles;
                const hasMeaningfulFiles = meaningfulFiles.length > 0;
                const shouldHide = !isCancelled || !hasMeaningfulFiles;
                await completeCancellation(shouldHide);
                if (isCancelled && hasMeaningfulFiles) {
                    setLastConvertedFiles(meaningfulFiles);
                    showPartialDownloadPopup(meaningfulFiles.length, () => {
                        downloadAllConvertedFiles();
                    });
                }
            } catch (cleanupErr) {
                console.error("[conversion] cleanup failed:", cleanupErr);
            }
            resetCancellation();
            isConverting = false;
            if (onConversionEnd) {
                const fn = onConversionEnd;
                onConversionEnd = null;
                try { fn(); } catch (e) { console.error("[conversion] onConversionEnd threw:", e); }
            }
        }
    };
}
