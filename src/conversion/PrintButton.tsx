import { useEffect, useRef } from "react";
import { Button } from "../components/ui/button.tsx";
import { preparePrintPage, type PreparedPrintPage } from "./printPage.ts";

export interface PrintButtonProps {
    html: string;
    title: string;
    label: string;
}

/**
 * A result-card button that prints `html`. The page is prepared as the button
 * appears, so the click can call print() before any await, and goes with it.
 */
export function PrintButton({ html, title, label }: PrintButtonProps) {
    const page = useRef<PreparedPrintPage | null>(null);
    const wanted = useRef(false);

    useEffect(() => {
        let gone = false;
        preparePrintPage(html, title).then(prepared => {
            if (gone) return prepared.dispose();
            page.current = prepared;
            // Pressed while still preparing. A phone may refuse this late call.
            if (wanted.current) prepared.print();
        }).catch(error => console.error("[print] could not prepare print view:", error));
        return () => {
            gone = true;
            page.current?.dispose();
            page.current = null;
        };
    }, [html, title]);

    return (
        <Button variant="plain" className="convert-notice-link" onClick={() => {
            if (page.current) page.current.print();
            else wanted.current = true;
        }}>{label}</Button>
    );
}
