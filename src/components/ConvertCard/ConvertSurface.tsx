import { TabBar } from "../CategoryTabs/TabBar.tsx";
import { CATEGORY_TABS, selectCategoryTab } from "../CategoryTabs/categoryTabs.ts";
import { useStore } from "../lib/useStore.ts";
import { HeroTitle } from "../shell/HeroTitle.tsx";
import { formatMode, isCategoryVisible } from "../store/store.ts";
import { fileInput, takeFiles } from "../UploadZone/UploadZone.ts";
import { ConvertCard } from "./ConvertCard.tsx";
import { convertView } from "./convertView.ts";

export function ConvertSurface({ hidden, onConvert }: { hidden?: boolean; onConvert: () => void }) {
    const { category, accept } = useStore(convertView);
    const mode = useStore(formatMode);
    const tabs = CATEGORY_TABS.map(t => ({ ...t, hidden: t.value !== "" && !isCategoryVisible(t.value, mode) }));
    return (
        <>
            <input ref={fileInput} id="file-input" type="file" multiple accept={accept || undefined}
                onChange={e => takeFiles(e.currentTarget.files)} />
            <HeroTitle id="hero-title" words="What will your file turn into today?"
                label="frogConvert - What will your file turn into today?" hidden={hidden} />
            <TabBar id="category-tabs" label="File format categories" attribute="data-category" choices={tabs} current={category}
                hidden={hidden} onPick={selectCategoryTab} />
            <ConvertCard hidden={hidden} onConvert={onConvert} />
            <p id="description" className="page-description entrance d6" style={hidden ? { display: "none" } : undefined}>
                Convert between 70+ formats, or compress them, right here in your browser. Your files never leave your device.
            </p>
        </>
    );
}
