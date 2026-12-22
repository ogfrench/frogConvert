/**
 * Build-time rendering of the page into index.html, so it paints its content
 * before any script runs. The vite config replaces `<!--prerender:name-->` with
 * the markup. Never imported by the app itself.
 */
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { App } from "./shell/App.tsx";

const nothing = () => { };

const PARTS: Record<string, () => ReactNode> = {
    app: () => <App onPickAppMode={nothing} onFormatModeChanged={nothing} onConvert={nothing} />,
};

export function prerender(name: string): string {
    const part = PARTS[name];
    if (!part) throw new Error(`index.html asks to prerender "${name}", which does not exist.`);
    return renderToString(part());
}
