import { createPortal } from "react-dom";
import "./FrogsworthWidget.css";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { clsx } from "clsx";
import { useSmallScreen } from "../lib/useSmallScreen.ts";
import { KAOMOJI, pick, type Context, type Face } from "./quips.ts";

const hasFiles = (e: DragEvent) => (e.dataTransfer?.types ?? []).includes("Files");

/** A frog that comments on what you are doing, when asked or when nothing happens for a while. */
function FrogsworthWidget({ getContext }: { getContext: () => Context }) {
    const [face, setFace] = useState<Face>("idle");
    const [bubble, setBubble] = useState({ text: "", label: undefined as string | undefined, visible: false, reveal: false, asked: false });
    const talk = useRef(() => { });

    useEffect(() => {
        let busy = false;
        let dragDepth = 0;
        let lastQuip: string | null = null;
        let step: ReturnType<typeof setTimeout>;
        let idle: ReturnType<typeof setTimeout>;

        const waitToTalk = (ms: number) => {
            clearTimeout(idle);
            idle = setTimeout(() => {
                if (busy || dragDepth) waitToTalk(30_000);
                else say();
            }, ms);
        };
        // Read out only when asked for: an idle quip would talk over the task.
        const say = (asked = false) => {
            busy = true;
            setFace("thinking");
            setBubble(b => ({ ...b, text: "...", visible: true, reveal: false, asked }));
            clearTimeout(step);
            step = setTimeout(() => {
                const { from, to, page, pdfTool } = getContext();
                const quip = pick(from, to, lastQuip, page, pdfTool);
                lastQuip = quip.text;
                // The label leaves out the visual ">" for screen readers.
                setBubble({ text: `> ${quip.text}`, label: quip.text, visible: true, reveal: true, asked });
                setFace(quip.face);
                busy = false;
                step = setTimeout(() => {
                    setBubble(b => ({ ...b, visible: false, reveal: false }));
                    waitToTalk(30_000);
                    step = setTimeout(() => setFace("idle"), 400);
                }, 5_000);
            }, 900);
        };
        talk.current = () => {
            if (busy) return;
            waitToTalk(30_000);
            say(true);
        };

        const onDragEnter = (e: DragEvent) => {
            if (hasFiles(e) && ++dragDepth === 1 && !busy) setFace("hungry");
        };
        const onDragLeave = (e: DragEvent) => {
            if (!hasFiles(e)) return;
            dragDepth = Math.max(0, dragDepth - 1);
            if (!dragDepth && !busy) setFace("idle");
        };
        const onDrop = () => {
            dragDepth = 0;
            if (!busy) setFace("idle");
        };
        window.addEventListener("dragenter", onDragEnter);
        window.addEventListener("dragleave", onDragLeave);
        window.addEventListener("drop", onDrop);
        waitToTalk(15_000);
        return () => {
            clearTimeout(step);
            clearTimeout(idle);
            window.removeEventListener("dragenter", onDragEnter);
            window.removeEventListener("dragleave", onDragLeave);
            window.removeEventListener("drop", onDrop);
        };
    }, [getContext]);

    const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        talk.current();
    };
    return (
        <div className="frogsworth-widget" role="button" aria-label="Ask Frogsworth" tabIndex={0} data-state={face}
            onClick={() => talk.current()} onKeyDown={onKeyDown}>
            <div className={clsx("frogsworth-bubble", bubble.visible && "visible", bubble.reveal && "frogsworth-reveal")}
                aria-live={bubble.asked ? "polite" : "off"} aria-label={bubble.label}>{bubble.text}</div>
            <div className="frogsworth-face" aria-hidden="true">{KAOMOJI[face]}</div>
        </div>
    );
}

/** In the page above the footer on a small screen, otherwise floating and last in the document, as tabbed to. */
export function Frogsworth({ getContext }: { getContext: () => Context }) {
    const small = useSmallScreen();
    const widget = <FrogsworthWidget getContext={getContext} />;
    return (
        <>
            <div id="frogsworth-slot">{small === true && widget}</div>
            {small === false && createPortal(widget, document.body)}
        </>
    );
}
