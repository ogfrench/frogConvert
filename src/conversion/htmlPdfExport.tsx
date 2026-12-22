import { useState } from "react";
import { DancingFrog } from "../components/Frogsworth/DancingFrog.tsx";
import { hidePopup, showPopup } from "../components/Popup/Popup.tsx";
import { ChoiceView, PopupButton, PopupFooter } from "../components/Popup/PopupViews.tsx";
import { DialogTitle } from "../components/ui/dialog.tsx";
import { shortenFileName } from "../components/utils/index.ts";
import { clearConvertSession } from "../components/persistence/convertPersist.ts";
import { preparePrintPage, type PreparedPrintPage } from "./printPage.ts";

// A second Convert trigger must not create another printable iframe while the
// first export sheet remains open, even if the underlying button is clicked
// programmatically.
let activeExport: symbol | null = null;

/** This UI handoff is intentionally limited to one browser HTML document. */
export function isBrowserHtmlPdfExport(from: string, to: string, fileCount: number, protocol: string): boolean {
    return fileCount === 1
        && (from.toLowerCase() === "html" || from.toLowerCase() === "htm")
        && to.toLowerCase() === "pdf"
        && protocol !== "app:";
}

function PreparingSheet() {
    return (
        <>
            <DialogTitle>Preparing PDF export</DialogTitle>
            <DancingFrog />
            <p>Getting your document ready…</p>
        </>
    );
}

function ReadySheet({ fileName, onPrint, onDone }: { fileName: string; onPrint: () => void; onDone: () => void }) {
    const [opened, setOpened] = useState(false);
    return (
        <>
            <DialogTitle>Save as PDF</DialogTitle>
            <DancingFrog />
            <p><b>{shortenFileName(fileName, 32)}</b> is ready to save.</p>
            <div className="convert-notice html-pdf-export-notice">
                <span className="convert-notice-title">{opened ? "Need to try again?" : "One last step"}</span>
                <p className="convert-notice-text">
                    {opened
                        ? 'Select "Save PDF" to reopen the options. Your file is saved only after you confirm.'
                        : 'In the print window, choose "Save as PDF" as the printer or destination, then press Save.'}
                </p>
            </div>
            <PopupFooter>
                {/* Must not await anything between the click and print(). */}
                <PopupButton onClick={() => { onPrint(); setOpened(true); }}>Save PDF</PopupButton>
                <PopupButton variant="secondary" onClick={onDone}>Done</PopupButton>
            </PopupFooter>
        </>
    );
}

function showPrintUnavailable(file: File): void {
    showPopup(<ChoiceView title="PDF options unavailable" body="We couldn't open the PDF options. Try again." actions={[
        { label: "Try again", primary: true, onClick: () => { hidePopup(); return showHtmlPdfExport(file); } },
        { label: "Done", onClick: hidePopup },
    ]} />);
}

/**
 * Prepare a native browser print view before offering its action. The final
 * print() must run directly in the button click for mobile browser activation.
 * This is not a conversion success screen: the app cannot know whether the
 * system print dialog was completed or dismissed.
 */
export async function showHtmlPdfExport(file: File): Promise<void> {
    if (activeExport) return;
    const exportId = Symbol();
    activeExport = exportId;
    let prepared: PreparedPrintPage | null = null;
    const isActive = () => activeExport === exportId;
    /** The sheet closed or something else took its place, even if the file never finishes reading. */
    const abandon = () => {
        if (!isActive()) return;
        activeExport = null;
        prepared?.dispose();
        prepared = null;
    };
    const fail = (error: unknown) => {
        console.error("[html-pdf] could not open the print view:", error);
        hidePopup();
        showPrintUnavailable(file);
    };

    showPopup(<PreparingSheet />, { onGone: () => { if (!prepared) abandon(); } });
    try {
        const title = file.name.replace(/\.html?$/i, "") || file.name;
        const source = await file.text();
        // Do not pull pdf-lib and the image renderer into the initial app shell.
        const { printableDocument } = await import("../handlers/svgForeignObject.ts");
        const html = printableDocument(source, title, { blockNetwork: true });
        if (!isActive()) return;

        const page = await preparePrintPage(html, title);
        if (!isActive()) return page.dispose();
        prepared = page;
    } catch (error) {
        if (isActive()) fail(error);
        return;
    }

    showPopup(<ReadySheet fileName={file.name}
        onPrint={() => {
            try {
                prepared?.print();
            } catch (error) {
                fail(error);
            }
        }}
        onDone={() => {
            // The explicit Done action ends this export workflow. Dismissing
            // the dialog or the system print window does not prove success.
            void clearConvertSession();
            hidePopup();
        }} />, { onGone: abandon });
}
