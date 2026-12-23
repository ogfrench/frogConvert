import { allOptionsRef, selectedFromIndex, selectedToIndex } from "../store/store.ts";
import { pdfShell } from "../PdfWorkspace/pdfShell.ts";
import type { Context } from "../Frogsworth/quips.ts";
import { appModeStore } from "./appMode.ts";

const format = (index: number | null) => index === null ? null : allOptionsRef.value[index].format.format;

/** What Frogsworth can comment on. Formats only mean something on the converter, and would win over the page. */
export function frogContext(): Context {
    const mode = appModeStore.get();
    if (mode === "compress") return { from: null, to: null, page: "compress" };
    if (mode === "pdf-editor") return { from: null, to: null, page: "pdf-editor", pdfTool: pdfShell.get().tool };
    return { from: format(selectedFromIndex.value), to: format(selectedToIndex.value), page: "convert" };
}
