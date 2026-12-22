import { useEffect, useState } from "react";
import { clsx } from "clsx";
import { useStore } from "../lib/useStore.ts";
import { appModeStore } from "./appMode.ts";
import { BackgroundEmojis } from "./BackgroundEmojis.tsx";
import { ConfettiButton } from "./ConfettiButton.tsx";
import { ConvertSurface } from "../ConvertCard/ConvertSurface.tsx";
import { CompressSurface } from "../CompressWorkspace/CompressSurface.tsx";
import { PdfSurface } from "../PdfWorkspace/PdfSurface.tsx";
import { CustomCursor } from "../CustomCursor/CustomCursor.tsx";
import { Frogsworth } from "../Frogsworth/Frogsworth.tsx";
import { frogContext } from "./frogContext.ts";
import { Footer } from "../Footer/Footer.tsx";
import { TopBar, type TopBarProps } from "../TopBar/TopBar.tsx";

/** Whether the page has moved under the header. */
function useScrolled(): boolean {
    const [scrolled, setScrolled] = useState(false);
    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 20);
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);
    return scrolled;
}

export interface AppProps extends TopBarProps {
    onConvert: () => void;
}

/**
 * The whole page. Rendered into index.html by the build and hydrated by
 * main.ts, so its first render must not depend on this browser: state read
 * from storage goes through a store's `prerendered` value.
 */
export function App({ onConvert, ...topBar }: AppProps) {
    const mode = useStore(appModeStore);
    return (
        <>
            <BackgroundEmojis />
            <header id="top-bar" className={clsx("entrance d1", useScrolled() && "scrolled")}><TopBar {...topBar} /></header>
            <ConvertSurface hidden={mode !== "converter"} onConvert={onConvert} />
            <PdfSurface hidden={mode !== "pdf-editor"} />
            <CompressSurface hidden={mode !== "compress"} />
            <Frogsworth getContext={frogContext} />
            <Footer />
            <ConfettiButton />
            <CustomCursor />
        </>
    );
}
