import "./FilesModal.css";
import {
  currentFiles, onClearFiles, onFilesChanged, getMaxFiles,
  checkFileSizeLimits, sortFilesByName,
} from "../store/store.ts";
import { closeDialog, openDialog } from "../Dialog/dialogs.tsx";
import { openFilePicker, showFileInUploadZone } from "../UploadZone/UploadZone.ts";
import { showSizeWarningPopup } from "../Popup/Popup.tsx";
import { markConvertDirty, clearConvertSession } from "../persistence/convertPersist.ts";
import { FilesView, filesStore } from "./FilesView.tsx";

/** Returns a friendly label for a MIME type, e.g. "image/png" -> "PNG image" */
function friendlyMimeLabel(mime: string): string {
  if (!mime) return "unknown type";
  const [category, subtype] = mime.split("/");
  const ext = (subtype || "").replace(/^x-/, "").split(";")[0].trim().toUpperCase();
  const categoryMap: Record<string, string> = {
    image: "image",
    audio: "audio file",
    video: "video",
    text: "text file",
    application: "file",
    font: "font",
  };
  const label = categoryMap[category] ?? "file";
  return ext ? `${ext} ${label}` : label;
}

// --- Files Management Modal ---

/**
 * Where this modal's files live, and who to tell when they change.
 *
 * The modal used to read and write `currentFiles` directly, which made it the
 * Converter's file manager rather than the app's. Compress then grew its own
 * inline list - same rows, same remove buttons, different code, and missing
 * whatever the modal had gained since. Two implementations of one idea is one
 * too many; this is the seam that lets both surfaces use the same modal.
 */
export type FilesModalSource = {
  get(): File[];
  set(files: File[]): void;
  /** Repaint the owning surface and mark its session dirty. */
  changed(): void;
  /** The list just emptied: drop the session and reset the surface. */
  emptied(): void;
  /**
   * Whether every file must share one format. The Converter needs this - it
   * routes the whole batch through a single conversion path - and Compress
   * deliberately does not, since taking a folder of mixed media is the point.
   */
  sameTypeOnly: boolean;
  /** The picker "Replace all" should open. */
  openPicker(): void;
  /** Where the footer button sends you back to, named. */
  backLabel: string;
};

/** The Converter's, and the default when a caller does not name one. */
const converterSource: FilesModalSource = {
  get: () => currentFiles.value,
  set: (files) => { currentFiles.value = files; },
  changed: () => {
    showFileInUploadZone(currentFiles.value);
    markConvertDirty("files");
    if (onFilesChanged.value) onFilesChanged.value(currentFiles.value);
  },
  emptied: () => {
    clearConvertSession();
    if (onClearFiles.value) onClearFiles.value();
  },
  sameTypeOnly: true,
  openPicker: openFilePicker,
  backLabel: "Go back to convert",
};

let active: FilesModalSource = converterSource;

const DIALOG = "files-modal";
const namesOf = (files: File[]) => files.map(f => f.name);
const showError = (error: string) => filesStore.set({ ...filesStore.get(), error });
const closeFilesModal = () => closeDialog(DIALOG);

export function openFilesModal(source: FilesModalSource = converterSource) {
  active = source;
  filesStore.set({ names: namesOf(source.get()), error: "" });
  openDialog(DIALOG, {
    view: <FilesView backLabel={source.backLabel} onClose={closeFilesModal} onDismissError={() => showError("")}
      onReplace={replaceFileAtIndex} onRemove={removeFileAtIndex}
      onAddMore={() => pickFiles({ multiple: true }, addMoreFiles)}
      onReplaceAll={() => { closeFilesModal(); source.openPicker(); }}
      onClear={() => { source.set([]); closeFilesModal(); source.emptied(); }} />,
    // The whole dialog takes a drop as "add more". Let through, it would reach
    // the upload zone's window handler, which replaces the list instead.
    content: {
      onDragOverCapture: e => e.preventDefault(),
      onDropCapture: e => {
        e.preventDefault();
        e.stopPropagation();
        addMoreFiles([...e.dataTransfer.files]);
      },
    },
  });
}

/** The browser's own file picker, for one use. */
function pickFiles({ multiple }: { multiple: boolean }, onPick: (files: File[]) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = multiple;
  input.addEventListener("change", () => onPick([...input.files ?? []]));
  input.click();
}

function applyFilesUpdate() {
  filesStore.set({ ...filesStore.get(), names: namesOf(active.get()) });
  active.changed();
}

function removeFileAtIndex(index: number) {
  const next = [...active.get()];
  next.splice(index, 1);
  active.set(next);
  if (next.length === 0) {
    closeFilesModal();
    active.emptied();
    return;
  }
  applyFilesUpdate();
}

function replaceFileAtIndex(index: number) {
  pickFiles({ multiple: false }, ([newFile]) => {
    if (!newFile) return;

    const referenceFile = active.get().find((_, i) => i !== index);
    if (active.sameTypeOnly && referenceFile && newFile.type !== referenceFile.type) {
      const expected = friendlyMimeLabel(referenceFile.type);
      const isPlural = active.get().length > 1;
      const label = isPlural ? `${expected}s` : expected;
      showError(`This file doesn’t match your current ${label}. Please only upload files of the same format.`);
      return;
    }

    const next = [...active.get()];
    next[index] = newFile;
    active.set(next);
    applyFilesUpdate();
  });
}

function addMoreFiles(newFiles: File[]) {
  if (newFiles.length === 0) return;
  showError("");

  // Dynamic file count cap based on device memory + file weight
  const projectedFiles = active.get().concat(newFiles);
  const maxFiles = getMaxFiles(projectedFiles);
  if (projectedFiles.length > maxFiles) {
    showError(`Too many files (${projectedFiles.length}). The limit for these files is ${maxFiles}.`);
    return;
  }

  const expectedType = active.get().length > 0 ? active.get()[0].type : newFiles[0].type;

  // Compress takes a mixed batch on purpose, so it opts out of this entirely.
  const matchingFiles = active.sameTypeOnly ? newFiles.filter(f => f.type === expectedType) : newFiles;
  const mismatchCount = newFiles.length - matchingFiles.length;
  if (mismatchCount > 0) {
    const expectedLabel = friendlyMimeLabel(expectedType);
    if (matchingFiles.length > 0) {
      showError(`${mismatchCount} file${mismatchCount > 1 ? "s were" : " was"} skipped - ${mismatchCount > 1 ? `they weren’t ${expectedLabel}s` : `it wasn’t a ${expectedLabel}`}. Added ${matchingFiles.length} matching file${matchingFiles.length > 1 ? "s" : ""}.`);
    } else {
      const isPluralCurrent = active.get().length > 1;
      const currentFilesText = isPluralCurrent
        ? `Your current files are ${expectedLabel}s`
        : `Your current file is a ${expectedLabel}`;

      const subj = newFiles.length > 1 ? "These files don’t" : "This file doesn’t";
      const target = isPluralCurrent ? `your current ${expectedLabel}s` : `your current ${expectedLabel}`;
      showError(`${subj} match ${target}. Please only upload files of the same format.`);
      return;
    }
  }

  const filesToAdd = mismatchCount > 0 ? matchingFiles : newFiles;
  const combinedFiles = active.get().concat(filesToAdd);

  // Size safeguard check
  const { level, totalSize } = checkFileSizeLimits(combinedFiles);
  if (level !== "ok") {
    closeFilesModal();
    showSizeWarningPopup(totalSize, combinedFiles.length, () => {
      const sorted = [...combinedFiles];
      sortFilesByName(sorted);
      active.set(sorted);
      applyFilesUpdate();
      openFilesModal(active);
    });
    return;
  }

  const sorted = [...combinedFiles];
  sortFilesByName(sorted);
  active.set(sorted);
  applyFilesUpdate();
}
