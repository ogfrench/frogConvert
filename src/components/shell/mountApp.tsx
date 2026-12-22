import { flushSync } from "react-dom";
import { hydrateRoot, type Root } from "react-dom/client";
import { App, type AppProps } from "./App.tsx";
import { ErrorBoundary } from "../lib/ErrorBoundary.tsx";

/** Takes over the prerendered page. Synchronous, so what runs next can query it. */
export function mountApp(container: HTMLElement, props: AppProps): Root {
    // React has already repaired the page by then (a translator or an extension
    // edited it first); the default would raise it as a crash.
    return flushSync(() => hydrateRoot(container, <ErrorBoundary><App {...props} /></ErrorBoundary>, {
        onRecoverableError: e => console.warn("[app] recovered while hydrating:", e),
    }));
}
