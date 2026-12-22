import { createRef, type ReactNode } from "react";
import { createStore } from "../lib/createStore.ts";
import type { Tool } from "./pdfSession.ts";

/** What the page around the PDF editor shows. The workspace fills it once its code has loaded. */
export interface PdfShell {
    tool: Tool;
    layout?: "ws-empty-layout" | "ws-extract-layout";
    body: ReactNode;
    error: string;
}

export const pdfShell = createStore<PdfShell>({ tool: "merge", body: null, error: "" });

export const pdfInput = createRef<HTMLInputElement>();

export const pdfShellHandlers = {
    pickTool: (_tool: Tool): void => { },
    pickFiles: (_files: File[]): void => { },
};
