import { useState } from "react";
import { TabBar } from "../CategoryTabs/TabBar.tsx";
import { useStore } from "../lib/useStore.ts";
import { HeroTitle } from "../shell/HeroTitle.tsx";
import { ALL_ACCEPT, compressCard, compressInput, narrowPicker, takePicked } from "./compressPicker.ts";

const KINDS = [
    { value: "", label: "Any" },
    { value: "image/*", label: "Image" },
    { value: "audio/*", label: "Audio" },
    { value: "video/*", label: "Video" },
    { value: "application/pdf,.pdf", label: "PDF" },
];

/** The page around the compress card, prerendered; the card itself arrives with the workspace's code. */
export function CompressSurface({ hidden }: { hidden?: boolean }) {
    const [kind, setKind] = useState("");
    const card = useStore(compressCard);
    const style = hidden ? { display: "none" } : undefined;
    return (
        <>
            <main id="compress-workspace" style={style} aria-label="Compress">
                <HeroTitle id="compress-hero-title" words="What will you compress today?" />
                {/* These say what can be compressed, and narrow the next browse. They never open the picker. */}
                <TabBar id="compress-category-tabs" label="What can be compressed" attribute="data-accept" choices={KINDS} current={kind}
                    onPick={value => { setKind(value); narrowPicker(value); }} />
                <div id="compress-card" className="card-base entrance d5">
                    <div id="compress-content">{card}</div>
                </div>
                <input ref={compressInput} id="compress-file-input" type="file" multiple accept={ALL_ACCEPT} style={{ display: "none" }}
                    onChange={e => takePicked(e.currentTarget)} />
            </main>
            <p id="compress-description" className="page-description entrance d6" style={style}>
                Compress images, audio, video and PDFs, right here in your browser. Your files never leave your device.
            </p>
        </>
    );
}
