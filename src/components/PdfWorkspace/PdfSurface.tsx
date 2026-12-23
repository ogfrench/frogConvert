import { clsx } from "clsx";
import { useStore } from "../lib/useStore.ts";
import { HeroTitle } from "../shell/HeroTitle.tsx";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs.tsx";
import { pdfInput, pdfShell, pdfShellHandlers } from "./pdfShell.ts";
import type { Tool } from "./pdfSession.ts";

const TOOLS = [["merge", "Merge"], ["organize", "Organize"], ["watermark", "Watermark"]] as const;

/** The page around the PDF editor, prerendered; the editor itself arrives with the workspace's code. */
export function PdfSurface({ hidden }: { hidden?: boolean }) {
    const { tool, layout, body, error } = useStore(pdfShell);
    const style = hidden ? { display: "none" } : undefined;
    const pick = (next: string) => { if (next !== tool) pdfShellHandlers.pickTool(next as Tool); };
    return (
        <>
            <Tabs value={tool} onValueChange={pick} asChild>
                <main id="pdf-workspace" style={style} aria-label="PDF Editor">
                    <HeroTitle id="pdf-hero-title" words="How will you shape your PDFs today?" />
                    <TabsList id="pdf-editor-tabs" className="entrance d4" aria-label="PDF tools">
                        {TOOLS.map(([value, label]) => (
                            // Radix picks on press; screen readers may send only a click.
                            <TabsTrigger key={value} value={value} id={`pdf-tab-${value}`} className={clsx(value === tool && "active")}
                                aria-controls="pdf-tool-content" onClick={() => pick(value)}>{label}</TabsTrigger>
                        ))}
                    </TabsList>
                    {/* Not Radix's panel, which suppresses the entrance animation. */}
                    <div id="pdf-tool-content" className={clsx("entrance d5", layout)} role="tabpanel" aria-labelledby={`pdf-tab-${tool}`}>{body}</div>
                    <div id="workspace-error" style={error ? undefined : { display: "none" }} role="alert">{error}</div>
                    <input ref={pdfInput} id="workspace-file-input" type="file" multiple accept=".pdf,application/pdf" style={{ display: "none" }}
                        onChange={e => {
                            const files = Array.from(e.currentTarget.files ?? []);
                            e.currentTarget.value = "";
                            pdfShellHandlers.pickFiles(files);
                        }} />
                </main>
            </Tabs>
            <p id="pdf-description" className="page-description entrance d6" style={style}>
                Merge, organize, and watermark PDFs right here in your browser. Your files never leave your device.
            </p>
        </>
    );
}
