import { createRef } from "react";
import { createSlot } from "../lib/slot.ts";

/** Filled by the workspace once its code has loaded. */
export const compressCard = createSlot();

export const compressInput = createRef<HTMLInputElement>();

/** Everything this surface takes. `.pdf` as well as the MIME, because some
 *  browsers hand over an empty type for a PDF picked from disk. */
export const ALL_ACCEPT = "image/*,audio/*,video/*,application/pdf,.pdf";

/**
 * Whether the next successful pick replaces the batch instead of adding to it.
 *
 * One input serves the drop zone and the replace button, and
 * a dismissed picker fires no event at all - so a flag set at click time would
 * survive that and turn the next drop-zone pick into a replace. Every caller
 * goes through `openPicker`, which rewrites the flag on each open, so the last
 * control pressed is always the one that decides.
 */
let replaceOnPick = false;

/** The family chosen with the pills; "" is everything. */
let kind = "";

export const narrowPicker = (accept: string) => { kind = accept; };

export function openPicker(accept = "", replace = false) {
  const input = compressInput.current;
  if (!input) return;
  replaceOnPick = replace;
  input.accept = accept || kind || ALL_ACCEPT;
  input.click();
}

let receive: ((files: File[], replace: boolean) => void) | null = null;
// The pills work before the workspace code has loaded; its pick waits for it.
let early: [File[], boolean] | null = null;

export const onCompressPick = (handler: NonNullable<typeof receive>) => {
  receive = handler;
  if (early) handler(...early);
  early = null;
};

export function takePicked(input: HTMLInputElement) {
  const files = Array.from(input.files ?? []);
  const replace = replaceOnPick;
  replaceOnPick = false;
  input.value = "";
  if (receive) receive(files, replace);
  else early = [files, replace];
}
