import { HeroTitle } from "../shell/HeroTitle.tsx";

const TOOLS = [["merge", "Merge"], ["organize", "Organize"], ["watermark", "Watermark"]] as const;

/** The page around the PDF editor, prerendered. PdfWorkspace.ts fills it in. */
export function PdfSurface({ hidden }: { hidden?: boolean }) {
    const style = hidden ? { display: "none" } : undefined;
    return (
        <>
            <main id="pdf-workspace" style={style} aria-label="PDF Editor">
                <HeroTitle id="pdf-hero-title" words="How will you shape your PDFs today?" />
                <nav id="pdf-editor-tabs" className="tab-bar entrance d4" aria-label="PDF tools" role="tablist">
                    {TOOLS.map(([tool, label], i) => (
                        <button key={tool} id={`pdf-tab-${tool}`} className={i === 0 ? "cat-tab active" : "cat-tab"} data-tool={tool} role="tab"
                            aria-selected={i === 0} aria-controls="pdf-tool-content" tabIndex={i === 0 ? 0 : -1}>{label}</button>
                    ))}
                </nav>
                <div id="pdf-tool-content" className="entrance d5" role="tabpanel" aria-labelledby="pdf-tab-merge" />
                <div id="workspace-error" style={{ display: "none" }} role="alert" />
                <input id="workspace-file-input" type="file" multiple accept=".pdf,application/pdf" style={{ display: "none" }} />
            </main>
            <p id="pdf-description" className="page-description entrance d6" style={style}>
                Merge, organize, and watermark PDFs right here in your browser. Your files never leave your device.
            </p>
        </>
    );
}
