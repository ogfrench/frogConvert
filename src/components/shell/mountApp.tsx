import { flushSync } from "react-dom";
import { hydrateRoot, type Root } from "react-dom/client";
import { App, type AppProps } from "./App.tsx";

/** Takes over the prerendered page. Synchronous, so what runs next can query it. */
export function mountApp(container: HTMLElement, props: AppProps): Root {
    return flushSync(() => hydrateRoot(container, <App {...props} />));
}
