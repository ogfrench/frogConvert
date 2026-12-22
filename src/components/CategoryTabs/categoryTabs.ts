import { DEFAULT_UPLOAD_LABEL } from "../../constants/ui.ts";
import { convertView, updateConvertView } from "../ConvertCard/convertView.ts";

export const CATEGORY_TABS = [
  { value: "", label: "Any" },
  { value: "image", label: "Image" },
  { value: "audio", label: "Audio" },
  { value: "video", label: "Video" },
  { value: "document", label: "Document" },
  { value: "archive", label: "Archive" },
  { value: "data", label: "Data" },
  { value: "font", label: "Font" },
  { value: "code", label: "Code" },
  { value: "other", label: "Other" },
];

let categoryChangeCallback: ((category: string) => void) | null = null;

export function initCategoryTabs(onCategoryChange: (category: string) => void) {
  categoryChangeCallback = onCategoryChange;
}

export const selectedCategory = (): string => convertView.get().category;

export function selectCategoryTab(category: string, { notify = true }: { notify?: boolean } = {}) {
  if (!CATEGORY_TABS.some(tab => tab.value === category)) return;
  updateConvertView({ category });
  if (notify) categoryChangeCallback?.(category);
}

export function updateCategoryText(hasFiles: boolean) {
  if (!hasFiles) updateConvertView({ label: DEFAULT_UPLOAD_LABEL });
}
