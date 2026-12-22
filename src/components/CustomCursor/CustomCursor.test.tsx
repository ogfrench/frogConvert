import { expect, test, describe } from "vitest";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { CustomCursor } from "./CustomCursor.tsx";

describe("CustomCursor Component", () => {
    test("initializes pointer tracker if not using coarse pointer", () => {
        // Mock matchMedia to simulate fine pointer (desktop)
        globalThis.matchMedia = (query: string) => ({
            matches: query === "(pointer: coarse)" ? false : true,
            media: query,
            onchange: null,
            addListener: () => { },
            removeListener: () => { },
            addEventListener: () => { },
            removeEventListener: () => { },
            dispatchEvent: () => false,
        }) as MediaQueryList;

        let cursor = document.getElementById("custom-cursor");
        expect(cursor).toBeNull();

        const root = createRoot(document.body.appendChild(document.createElement("div")));
        flushSync(() => root.render(<CustomCursor />));

        cursor = document.getElementById("custom-cursor");
        expect(cursor).not.toBeNull();
        expect(cursor?.tagName.toLowerCase()).toBe("div");
        expect(document.documentElement.classList.contains("custom-cursor-active")).toBe(true);

        flushSync(() => root.unmount());
        expect(document.getElementById("custom-cursor")).toBeNull();
        expect(document.documentElement.classList.contains("custom-cursor-active")).toBe(false);
    });
});
