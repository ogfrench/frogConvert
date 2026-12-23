import { createRef } from "react";
import {
  currentFiles, getMaxFiles, checkFileSizeLimits,
  onFilesChanged, onClearFiles, sortFilesByName,
  allOptionsRef, isLoadingHandlers, isLoadingPhase2, isFileSupported,
} from "../store/store.ts";
import { DEFAULT_UPLOAD_LABEL } from "../../constants/ui.ts";
import { showSizeWarningPopup, showFileTypeMismatchPopup, showUploadSummaryPopup, LEGACY_OFFICE_HINT, type UploadResult } from "../Popup/Popup.tsx";
import { showToast } from "../Toast/Toast.tsx";
import { shortenFileName } from "../utils/index.ts";
import { appModeStore } from "../shell/appMode.ts";
import { updateConvertView } from "../ConvertCard/convertView.ts";
import { markConvertDirty, clearConvertSession } from "../persistence/convertPersist.ts";

// --- Drop zone ---

export function initUploadZone(
  onFilesSelected: (files: File[]) => void,
  onClearFile: () => void,
) {
  onFilesChanged.value = onFilesSelected;
  onClearFiles.value = onClearFile;
}

/** The page's one file input for conversions. */
export const fileInput = createRef<HTMLInputElement>();
export const openFilePicker = () => fileInput.current?.click();

export function clearFiles() {
  currentFiles.value = [];
  clearConvertSession();
  onClearFiles.value?.();
}

/** Whether every file being dragged is a kind the app cannot read. */
export function isDragRejected(e: DragEvent): boolean {
  const options = allOptionsRef.value;
  const items = Array.from(e.dataTransfer?.items ?? []);
  return options.length > 0 && items.length > 0 && items.every(item =>
    !!item.type && item.type !== "application/octet-stream"
    && !options.some(o => o.format.from && o.format.mime === item.type));
}

/** Files dropped or pasted anywhere on the page, while the converter is the workspace on screen. */
export function listenForDroppedFiles(): () => void {
  const onDragover = (e: Event) => e.preventDefault();
  const onDrop = (e: DragEvent) => {
    if (appModeStore.get() !== "converter" || !e.dataTransfer) return;
    e.preventDefault();
    takeFiles(e.dataTransfer.files);
  };
  const onPaste = (e: ClipboardEvent) => {
    if (appModeStore.get() === "converter" && e.clipboardData) takeFiles(e.clipboardData.files);
  };
  window.addEventListener("dragover", onDragover);
  window.addEventListener("drop", onDrop);
  window.addEventListener("paste", onPaste);
  return () => {
    window.removeEventListener("dragover", onDragover);
    window.removeEventListener("drop", onDrop);
    window.removeEventListener("paste", onPaste);
  };
}

export function takeFiles(inputFiles: Iterable<File> | null) {
  const files = Array.from(inputFiles ?? []);
  if (files.length === 0) return;

  // Reject unsupported files before they enter the pipeline.
  // Only filter when handlers are fully loaded; during cold start fall through to the
  // existing loading-phase handling in the onFilesSelected callback.
  if (!isLoadingHandlers.value && !isLoadingPhase2.value && allOptionsRef.value.length > 0) {
    const unsupported = files.filter(f => !isFileSupported(f, allOptionsRef.value));
    if (unsupported.length === files.length) {
      if (files.length === 1) {
        const ext = files[0].name.split(".").pop()?.toUpperCase() ?? "?";
        const hint = LEGACY_OFFICE_HINT[ext.toLowerCase()];
        const msg = hint
          ? `.${ext} isn't supported. Open it in ${hint.app} and save as .${hint.modern} to convert it here.`
          : `.${ext} isn't supported yet.`;
        showToast(msg, "warn", 8000);
      } else {
        const results: UploadResult[] = files.map(f => ({ name: f.name, status: "skipped", reason: "unsupported" }));
        showUploadSummaryPopup(results);
      }
      return;
    }
  }

  // Dynamic file count cap based on device memory + file weight
  const maxFiles = getMaxFiles(files);
  if (files.length > maxFiles) {
    const results: UploadResult[] = files.map(f =>
      ({ name: f.name, status: "skipped", reason: "file-limit" }));
    showUploadSummaryPopup(results, { files: maxFiles });
    return;
  }

  const proceedWithFiles = (filesToUse: File[]) => {
    const applySelection = () => {
      sortFilesByName(filesToUse);
      currentFiles.value = filesToUse;
      markConvertDirty('files');
      onFilesChanged.value?.(filesToUse);
    };

    // Size safeguard check
    const { level, totalSize } = checkFileSizeLimits(filesToUse);
    if (level !== "ok") {
      showSizeWarningPopup(totalSize, filesToUse.length, applySelection);
      return;
    }
    applySelection();
  };

  if (files.some(c => c.type !== files[0].type)) {
    showFileTypeMismatchPopup(files, (filtered) => {
      proceedWithFiles(filtered);
    });
    return;
  }
  proceedWithFiles(files);
}

export function showFileInUploadZone(files: File[]) {
  currentFiles.value = files;
  markConvertDirty('files');
  const first = shortenFileName(files[0].name);
  updateConvertView({
    fileName: files.length > 1 ? `${first} (+${files.length - 1} more)` : first,
    label: files.length > 1 ? `${files.length} files selected` : "",
  });
}

export function showDetectedFormat(formatName: string, fileCount: number = 1) {
  const format = formatName.toUpperCase();
  updateConvertView({
    label: fileCount > 1 ? `${fileCount} files ready, converting from ${format}` : `Ready to convert from ${format}`,
  });
}

export function resetUploadZone() {
  if (fileInput.current) fileInput.current.value = "";
  updateConvertView({ fileName: "", label: DEFAULT_UPLOAD_LABEL });
  currentFiles.value = [];
  clearConvertSession();
}
