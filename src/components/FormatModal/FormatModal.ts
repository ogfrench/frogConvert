import { createElement } from "react";
import { flushSync } from "react-dom";
import type { FileFormat, FormatHandler } from "../../core/FormatHandler/FormatHandler.ts";
import "./FormatModal.css";
import { CATEGORY_LABELS, formatDisplayName, formatMode, activeCategory, allOptionsRef, isLoadingPhase2, isLoadingHandlers, reachableIdentifiers, selectedFromIndex } from "../store/store.ts";
import { buildFormatList } from "./formatList.ts";
import { FormatPicker, formatListStore } from "./FormatPicker.tsx";
import { isSameFormatCompressible } from "../../core/compression/resolveCompressor.ts";
import { closeDialog, isDialogOpen, openDialog } from "../Dialog/dialogs.tsx";
import { isTouchUi } from "../../core/utils/touchUi.ts";
import { updateConvertView } from "../ConvertCard/convertView.ts";
import { updateOfficeNotice } from "./officeNotice.ts";

// --- Format modal ---

export const FORMAT_DIALOG = "format-modal";
let searchText = "";
let pickFormat: (index: number) => void = () => { };

export const isFormatModalOpen = () => isDialogOpen(FORMAT_DIALOG);

export function closeFormatModal() {
  closeDialog(FORMAT_DIALOG);
}

export function openFormatModal() {
  const label = CATEGORY_LABELS[activeCategory.value];
  filterFormats("");
  openDialog(FORMAT_DIALOG, {
    view: createElement(FormatPicker, {
      title: label ? `Choose ${label.toLowerCase()} format` : "Choose format",
      onSearch: filterFormats,
      onPick: (index: number) => pickFormat(index),
      onClose: closeFormatModal,
    }),
    // Not on touch, where focusing the search opens the keyboard over the list.
    initialFocus: isTouchUi() ? undefined : "#format-search",
  });
}

export function filterFormats(query: string) {
  // Search the registry, not the already tier-filtered DOM.
  renderFormatOptions(allOptionsRef.value, activeCategory.value, query);
}

export function initFormatModal(
  allOptions: Array<{ format: FileFormat; handler: FormatHandler }>,
  onSelectFormat: (index: number) => void,
) {
  allOptionsRef.value = allOptions;
  pickFormat = onSelectFormat;
}

export function setSelectedFormat(index: number, allOptions: Array<{ format: FileFormat; handler: FormatHandler }>) {
  const opt = allOptions[index];
  if (opt) updateConvertView({ formatLabel: formatDisplayName(opt.format), formatChosen: true });
}

export function clearFormatSelection(activeCategory: string = "") {
  const label = CATEGORY_LABELS[activeCategory];
  updateConvertView({ formatLabel: label ? `Choose ${label} format...` : "Choose a format...", formatChosen: false });
}

/**
 * What the Convert button says while it cannot yet be pressed.
 *
 * It used to say "Loading formats…", which is wrong twice. The formats are
 * already on screen - you can open the picker and choose PNG - so a user who
 * has just done that reads a button claiming to be loading the thing they are
 * looking at. What is actually still arriving is the converter code, tens of
 * megabytes of it, fetched in the background.
 *
 * On a slow connection this state lasts a long time, and "loading" with no
 * subject and no motion is indistinguishable from frozen. Naming the download,
 * and saying plainly when there is no connection to download over, is the
 * whole fix - there is no progress number to give, because the handlers arrive
 * as a set of independent chunks.
 */
function waitingLabel(): string {
    if (!isLoadingHandlers.value) return "Convert";
    // `navigator.onLine` false is reliable (no network interface); true is a
    // hint only. Used in that direction, it is worth stating: the download
    // this button is waiting on cannot possibly finish.
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return offline ? "Offline - can't finish downloading" : "Downloading converters…";
}

export function updateConvertButtonState(selectedFromIndex: number | null, selectedToIndex: number | null) {
  const from = selectedFromIndex === null ? undefined : allOptionsRef.value[selectedFromIndex];
  const to = selectedToIndex === null ? undefined : allOptionsRef.value[selectedToIndex];
  const ready = selectedFromIndex !== null && selectedToIndex !== null;
  // Converts nothing, so the button and the hint say so before it is pressed.
  const same = !!from && !!to && from.format.mime === to.format.mime && from.format.format === to.format.format;

  updateConvertView({
    button: {
      text: !ready ? waitingLabel() : same ? "Download original" : "Convert",
      ready,
      // Breathes only while waiting on a download: plain grey reads as broken
      // on a slow connection, where this can last a minute.
      waiting: !ready && isLoadingHandlers.value,
    },
    hint: same ? (isSameFormatCompressible(from.format, allOptionsRef.value) ? "same-format-compressible" : "same-format")
      // Stated wherever it is offered (#19), and this is the last moment before the user commits.
      : ready && from?.format.format === "ai" ? "illustrator"
      : null,
  });
  updateOfficeNotice(from?.format.extension, to?.format.extension);
}

// --- Format list rendering ---

export function renderFormatOptions(
  allOptions: Array<{ format: FileFormat; handler: FormatHandler }>,
  category: string,
  query = searchText,
) {
  searchText = query;
  activeCategory.value = category;
  const fromIdx = selectedFromIndex.value;
  const model = buildFormatList({
    options: allOptions,
    category,
    query,
    mode: formatMode.value,
    reachable: reachableIdentifiers.value,
    sourceExtension: fromIdx !== null ? (allOptions[fromIdx]?.format.extension ?? null) : null,
    loadingMore: isLoadingPhase2.value,
  });
  // Synchronous, so an option is there to focus or measure straight away.
  flushSync(() => formatListStore.set(model));
}
