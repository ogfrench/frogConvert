/** What to say when a conversion did not produce a file. */
import type { ReactNode } from "react";
import { showAlertPopup } from "../components/Popup/Popup.tsx";
import { SUPPORT_CONTACT_TEXT, GENERIC_CONVERSION_ERROR_TEXT, CONVERSION_NOT_AVAILABLE_TEXT, isOffline, OFFLINE_MESSAGE, type UserErrorInfo } from "../core/userText/userErrors.ts";
import { modeCopy } from "./cancellation.ts";

const Detail = ({ children }: { children: ReactNode }) => <span className="muted-text error-detail">{children}</span>;
const contact = <Detail>{SUPPORT_CONTACT_TEXT}</Detail>;

export function showConversionNotFoundPopup(fromFormat: string, toFormat: string) {
    showAlertPopup(
        "Conversion not available yet",
        <><b>{fromFormat}</b> to <b>{toFormat}</b> isn't available yet.{contact}</>,
    );
}

export function showConversionFailedPopup(fromFormat: string, toFormat: string, error: UserErrorInfo) {
    // Cancellation routes through showPartialDownloadPopup; if one ever leaks
    // here, don't render it under a failure title.
    if (error.kind === "cancelled") return;

    // Offline outranks every other diagnosis. The converters are fetched on
    // first use, so with no network the failure is always the download and
    // never the file - and "the converter isn't available yet" would send
    // someone hunting for a problem that reconnecting fixes.
    if (isOffline()) {
        showAlertPopup("You're offline", OFFLINE_MESSAGE);
        return;
    }

    // Suppress the muted detail line when error.message is one of the catch-all
    // strings already conveyed by the kind-specific body. Specific messages
    // (password-protected, worker crashed, etc.) still surface.
    const isInformativeDetail =
        error.message.length > 0
        && error.message !== GENERIC_CONVERSION_ERROR_TEXT
        && error.message !== CONVERSION_NOT_AVAILABLE_TEXT;
    const detail = isInformativeDetail && <Detail>{error.message}</Detail>;
    const fromTo = <><b>{fromFormat}</b> to <b>{toFormat}</b></>;

    // The engine, not the file. Said before anything else, because every other
    // message here would send the user to look at their document.
    if (error.kind === "engine_download") {
        showAlertPopup("Couldn't download the converter", error.message);
        return;
    }

    if (error.kind === "not_available") {
        showAlertPopup(
            "Conversion not available yet",
            <>{fromTo} isn't available yet.{detail}{contact}</>,
        );
        return;
    }
    if (error.kind === "unknown") {
        // Default for unrecognised errors: a capability gap, not a file issue.
        // Don't blame the file when we have no positive evidence the input is
        // the cause; surface the maintainer email so the user can flag it.
        showAlertPopup(
            "Conversion not available yet",
            <>{fromTo} didn't complete this time. Try a different target format or another file.{detail}{contact}</>,
        );
        return;
    }

    const copy = modeCopy();
    if (error.kind === "input_issue") {
        showAlertPopup(
            copy.failedTitle,
            <>{fromTo} didn't go through. The file may be password-protected, corrupted, or in a variant the {copy.toolLabel} can't read.{detail}{contact}</>,
        );
        return;
    }
    // runtime_failure
    showAlertPopup(
        copy.failedTitle,
        <>{fromTo} was interrupted. Try again, or use a smaller file.{detail}{contact}</>,
    );
}

export function showUnexpectedFailurePopup(message: string) {
    showAlertPopup("Conversion failed", <>{message}{contact}</>);
}

/** Input and output are the same format, so the originals are handed back. */
export function showNothingToConvertPopup(format: string, fileCount: number, fileName: string) {
    showAlertPopup("No conversion needed", fileCount === 1
        ? <><b>{fileName}</b> is already a <b>{format}</b> file, so there's nothing to convert. Downloading the original for you.</>
        : <>These <b>{fileCount} files</b> are already in <b>{format}</b> format, so there's nothing to convert. Downloading the originals for you.</>);
}
