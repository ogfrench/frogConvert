import { flushSync } from "react-dom";
import { createStore } from "../lib/createStore.ts";

/** What the convert card shows. The functions that change it live with the feature they belong to. */
export interface ConvertView {
    category: string;
    /** The line above the drop zone. */
    label: string;
    /** Empty while no file is chosen. */
    fileName: string;
    /** The kinds of file the browser's own picker offers. */
    accept: string;
    formatLabel: string;
    formatChosen: boolean;
    button: { text: string; ready: boolean; waiting: boolean };
    /** Why the chosen pair deserves a word before converting. */
    hint: null | "same-format" | "same-format-compressible" | "illustrator";
}

export const convertView = createStore<ConvertView>({
    category: "",
    label: "",
    fileName: "",
    accept: "",
    formatLabel: "Choose a format...",
    formatChosen: false,
    button: { text: "Convert", ready: false, waiting: false },
    hint: null,
});

/** Synchronous, so what runs next can read the card. */
export function updateConvertView(change: Partial<ConvertView>): void {
    flushSync(() => convertView.set({ ...convertView.get(), ...change }));
}
