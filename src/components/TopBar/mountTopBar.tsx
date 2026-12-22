import "./TopBar.css";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { TopBar, type TopBarProps } from "./TopBar.tsx";

/** Takes over the prerendered header. Synchronous, so what runs next can query it. */
export function mountTopBar(header: HTMLElement, props: TopBarProps): () => void {
    const root = createRoot(header);
    flushSync(() => root.render(<TopBar {...props} />));
    return () => root.unmount();
}
