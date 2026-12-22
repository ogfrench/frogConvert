import "./conversion.css";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { EnginesLoadingDialog, PartialDownloadDialog } from "./ConvertDialogs.tsx";
import { JobDialog, jobStore, type Job, type JobMessage, type ProgressPhase } from "./JobDialog.tsx";
import { showPopup, hidePopup, popupShows } from "../components/Popup/Popup.tsx";
import { updateTopDialog } from "../components/Dialog/dialogs.tsx";
import { ensureMinDuration } from "../components/utils/index.ts";

export let isCancelled = false;
let canHardCancel = true;
let _currentFileIndex = 0;
let _currentFileTotal = 0;

export type ConversionMode = "convert" | "compress";
let _activeMode: ConversionMode = "convert";
export function setActiveConversionMode(mode: ConversionMode) {
    _activeMode = mode;
}
/**
 * One verb for stopping, everywhere.
 *
 * The app used to run two vocabularies side by side: the button said "Cancel
 * compression", the interstitial said "Cancelling compression", the finished
 * state said "Compression cancelled" - and then the results list labelled those
 * same files *stopped*, and the partial-download popup said they were converted
 * "before stopping". One popup managed to say "cancelled" in its title and
 * "stopping" in its body.
 *
 * Settled on **stop**. It is the plainer word, it is what the results rows and
 * the documentation already used, and on a button that abandons work in flight
 * it is the more accurate one: "Cancel" in a dialog usually means *dismiss this
 * dialog*, which is the opposite of what this control does.
 */
export function modeCopy() {
    return _activeMode === "compress"
        ? {
            verb: "compressed",
            verbIng: "compressing",
            action: "compression",
            failedTitle: "Compression failed",
            routeLabel: "compression route",
            toolLabel: "compressor",
            readyLabel: "Ready to compress!",
            cancellingTitle: "Stopping compression",
            cancelledTitle: "Compression stopped",
            cancelButton: "Stop compression",
            titleIng: "Compressing...",
            actionButton: "Compress now",
            successTitleSingle: "File compressed! 🎉",
            successTitleBatch: "Files compressed! 🎉",
        }
        : {
            verb: "converted",
            verbIng: "converting",
            action: "conversion",
            failedTitle: "Conversion failed",
            routeLabel: "conversion route",
            toolLabel: "converter",
            readyLabel: "Ready to convert!",
            cancellingTitle: "Stopping conversion",
            cancelledTitle: "Conversion stopped",
            cancelButton: "Stop conversion",
            titleIng: "Converting...",
            actionButton: "Convert now",
            successTitleSingle: "File converted! 🎉",
            successTitleBatch: "Files converted! 🎉",
        };
}

export function resetCancellation() {
    isCancelled = false;
    canHardCancel = true;
    _currentFileIndex = 0;
    _currentFileTotal = 0;
    _activeMode = "convert";
    cancelStartTime = null;
    if (hardCancelTimeoutId !== null) {
        clearTimeout(hardCancelTimeoutId);
        hardCancelTimeoutId = null;
    }
    forceCleanupCallback = null;
}

/**
 * Tell the cancel system whether the current conversion path can be
 * interrupted mid-file. True = every hop is worker-based (cancel terminates
 * the worker instantly). False = path has at least one `requiresMainThread`
 * handler, which can't be interrupted inside `doConvert`, so the loop has
 * to wait for the current file to finish. Call this after every findConversionPath.
 */
export function setCanHardCancel(v: boolean) {
    canHardCancel = v;
}

/**
 * Tell the cancel system which file (1-based) is currently being converted
 * and the total count, so the cancel copy can read "Finishing file 2 of 3".
 */
export function setCurrentFileProgress(current: number, total: number) {
    _currentFileIndex = current;
    _currentFileTotal = total;
}

export function setCancelled(val: boolean) {
    isCancelled = val;
}

let workerCancelCallback: (() => void) | null = null;

export function setWorkerCancelCallback(cb: (() => void) | null) {
    workerCancelCallback = cb;
}

let cancelStartTime: number | null = null;
const CANCEL_MIN_MS = 1200;

export async function completeCancellation(shouldHide = true) {
    if (cancelStartTime === null) return;
    await ensureMinDuration(cancelStartTime, CANCEL_MIN_MS);
    cancelStartTime = null;
    if (shouldHide) {
        hidePopup();
    }
}

/** Synchronous, so the dialog is never behind the job. */
function updateJob(change: Partial<Job>) {
    const next = { ...jobStore.get(), ...change };
    if (popupShows(JobDialog)) flushSync(() => jobStore.set(next));
    else jobStore.set(next);
}

export function showConversionInProgress(
    message: JobMessage,
    title: string = modeCopy().titleIng,
    phase: ProgressPhase = "converting",
) {
    // Once a stop is under way its own words stay up.
    if (cancelStartTime !== null) return;
    if (popupShows(JobDialog)) {
        updateJob({ title, phase, message });
        return;
    }
    updateJob({ title, phase, message, stop: null });
    showPopup(createElement(JobDialog), { persistent: true });
}

// Hard-timeout for cancellation. If the worker doesn't yield (stuck inside a
// synchronous WASM call), workerCancelCallback may never run, and the UI
// stays on "Cancelling..." forever. After this window we give up waiting and
// force the finally path to run, even if the worker ack never arrives.
const HARD_CANCEL_TIMEOUT_MS = 2000;
let hardCancelTimeoutId: ReturnType<typeof setTimeout> | null = null;
let forceCleanupCallback: (() => void) | null = null;

/** Registered by the conversion flow so the hard-cancel timer can force an
 *  abort even when the worker never acks. */
export function setForceCleanupCallback(cb: (() => void) | null) {
    forceCleanupCallback = cb;
}

function armHardCancelTimer() {
    if (hardCancelTimeoutId !== null) clearTimeout(hardCancelTimeoutId);
    hardCancelTimeoutId = setTimeout(() => {
        hardCancelTimeoutId = null;
        if (forceCleanupCallback) {
            console.warn("[cancellation] worker did not ack cancel within timeout, forcing cleanup");
            const fn = forceCleanupCallback;
            forceCleanupCallback = null;
            try { fn(); } catch (e) { console.error("[cancellation] forceCleanup threw:", e); }
        }
    }, HARD_CANCEL_TIMEOUT_MS);
}

/**
 * Single cancel handler. Behavior is path-aware, not click-count-aware:
 *
 * - **`canHardCancel = true`** (every hop runs in a worker): terminate the
 *   worker, show the brief "Stopping conversion / Stopping now..." popup.
 *   The in-flight file is discarded; already-converted files are kept and
 *   offered via the partial-download popup in the conversion's finally block.
 *
 * - **`canHardCancel = false`** (at least one hop is `requiresMainThread`,
 *   e.g. pdftoimg): the current file can't be interrupted inside `doConvert`.
 *   Update the status copy in place to say so honestly ("Finishing file N of M,
 *   then stopping"), remove the cancel button, and let the loop exit naturally
 *   on the next iteration when it sees `isCancelled`.
 *
 * Escape key routes here via ensureCancelButton().
 */
export function triggerCancellation() {
    if (isCancelled) return;  // guard against double-calls overwriting cancelStartTime
    isCancelled = true;

    if (canHardCancel) {
        cancelStartTime = performance.now();
        workerCancelCallback?.();
        workerCancelCallback = null;
        armHardCancelTimer();

        updateJob({ title: modeCopy().cancellingTitle, phase: "idle", message: "Stopping now...", stop: null });
        showPopup(createElement(JobDialog), { persistent: true });
    } else {
        // Update status copy in place BEFORE setting cancelStartTime. The
        // guard at the top of showConversionInProgress bails once cancelStartTime
        // is non-null, so we need to get the final update in first.
        // "this file", not "the current file". Both lines below have a row
        // budget: measured in Chromium against the real app at a 320px
        // viewport, the notice's paragraph is 250px wide and the four-row
        // floor gives it 89.6px, which buys one row of main copy, one for the
        // engine's detail and two for the note. "Finishing the current file,
        // then stopping." is 42 characters and wraps to two, which took the
        // whole block to 128.73px and grew the modal to 432.73px against the
        // 393.59px every other phase sits at. At 35 characters this is one row,
        // as is the "file 2 of 3" form at 37.
        const fileRef = _currentFileTotal > 1
            ? `file ${_currentFileIndex} of ${_currentFileTotal}`
            : "this file";
        showConversionInProgress({
            kind: "finishing",
            main: `Finishing ${fileRef}, then stopping.`,
            // 76 characters, which is two rows at 250px. Three would not fit
            // under the four-row floor.
            note: "this step can't be interrupted mid-file. Refresh the page to stop right now.",
            // Reserved empty, so the engine's detail arrives into a row that
            // was already there. See updateCancelProgress.
            live: "",
        }, modeCopy().cancellingTitle);
        // Disabled rather than removed: clicking it again only hits the
        // isCancelled guard and is a no-op, but taking the footer off the modal
        // takes ~110px of box with it, and shrinking the modal in the same
        // frame the user pressed Stop reads as the dialog collapsing under
        // them. A disabled control is just as dead and weighs the same.
        setCancelEnabled(false);
        cancelStartTime = performance.now();
        // No watchdog here: soft cancel promises to finish the current file.
        // The hard-cancel watchdog exists to rescue a stuck worker that never
        // acks terminate(). Main-thread handlers can't be terminated, so firing
        // it would break the "finish the current file" promise; users who
        // really need out are told to refresh.
    }
}

/**
 * Keep the UI alive during a soft cancel: the cancel title + "Finishing file
 * N of M" line stay locked, but the handler can push its live progress (page
 * counter, encode timestamp) into a sub-line so the user sees the work is
 * actually still happening.
 *
 * Called via `slowHandle.update({ detail })`, the same channel that feeds the
 * normal slow-conversion notice. No-op when cancel isn't active.
 *
 * Fills a row the notice already reserves, so the box does not grow under the
 * user one beat after they pressed Stop. The hard-cancel popup has no such row:
 * its worker is gone, and there is nothing left to report on.
 */
export function updateCancelProgress(detail: string) {
    const { message } = jobStore.get();
    if (cancelStartTime === null || !detail) return;
    if (typeof message === "string" || message.kind !== "finishing") return;
    updateJob({ message: { ...message, live: detail } });
}

export function removeCancelButton() {
    updateJob({ stop: null });
    updateTopDialog({ onEscape: undefined });
}

/**
 * Take stopping off the table without taking the footer off the dialog.
 *
 * There are stretches of a run where it isn't offered: the warm-up before a
 * retry path search, the ZIP packing at the end, the wind-down after a soft
 * cancel. A disabled button plus an unbound Escape says so while leaving the
 * footer's ~110px where they were.
 *
 * Safe to call before the button exists; the phases that mount it call
 * {@link ensureCancelButton}, which leaves it enabled.
 */
export function setCancelEnabled(enabled: boolean) {
    const { stop } = jobStore.get();
    if (!stop) return;
    updateJob({ stop: { ...stop, enabled } });
    updateTopDialog({ onEscape: enabled ? triggerCancellation : undefined });
}

export function ensureCancelButton() {
    updateJob({ stop: { label: modeCopy().cancelButton, enabled: true, onStop: triggerCancellation } });
    updateTopDialog({ onEscape: triggerCancellation });
}

/** `onConvert` runs when the user picks up where they left off, once the engines are in. */
export function showEnginesLoadingPopup(onConvert: () => void) {
    const { action, readyLabel, actionButton } = modeCopy();
    showPopup(createElement(EnginesLoadingDialog, {
        action, readyLabel, actionButton,
        onDismiss: hidePopup,
        onConvert: () => {
            hidePopup();
            onConvert();
        },
    }));
}

export function showPartialDownloadPopup(count: number, onDownload: () => void) {
    const { cancelledTitle, verb } = modeCopy();
    showPopup(createElement(PartialDownloadDialog, {
        title: cancelledTitle,
        message: `${count} file${count > 1 ? "s" : ""} ${count > 1 ? "were" : "was"} successfully ${verb} before stopping.`,
        count,
        onDownload: () => {
            onDownload();
            hidePopup();
        },
        onDone: () => hidePopup(),
    }));
}
