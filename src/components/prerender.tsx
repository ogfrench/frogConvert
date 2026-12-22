/**
 * Build-time rendering of the parts of index.html that React owns. The vite
 * config replaces `<!--prerender:name-->` with the markup, so the page paints
 * its content before any script runs. Never imported by the app itself.
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Footer } from "./Footer/Footer.tsx";
import { TopBar } from "./TopBar/TopBar.tsx";

const PARTS: Record<string, () => ReactNode> = {
    footer: () => <Footer />,
    topbar: () => <TopBar onPickAppMode={() => {}} onFormatModeChanged={() => {}} />,
};

export function prerender(name: string): string {
    const part = PARTS[name];
    if (!part) throw new Error(`index.html asks to prerender "${name}", which does not exist.`);
    return renderToStaticMarkup(part());
}
