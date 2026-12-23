import "./CustomCursor.css";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clsx } from "clsx";

const HOVER_CHECK_INTERVAL = 100; // ms
const CURSOR_LERP_BASE = 0.2; // lerp factor calibrated at 60fps
const FRAME = 1000 / 60;

function Cursor() {
    const bead = useRef<HTMLDivElement>(null);
    const [interactive, setInteractive] = useState(false);
    const [pressed, setPressed] = useState(false);

    useEffect(() => {
        document.documentElement.classList.add("custom-cursor-active");
        const mouse = { x: -100, y: -100 };
        const at = { x: -100, y: -100 };
        let lastHoverCheck = 0;
        const onMove = (e: MouseEvent) => {
            mouse.x = e.clientX;
            mouse.y = e.clientY;
            const now = Date.now();
            if (now - lastHoverCheck <= HOVER_CHECK_INTERVAL) return;
            lastHoverCheck = now;
            setInteractive(!!(e.target as HTMLElement).closest("a, button, input, select, label, .clickable, .cat-tab, #upload-zone"));
        };
        const onDown = () => setPressed(true);
        const onUp = () => setPressed(false);
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mousedown", onDown);
        document.addEventListener("mouseup", onUp);

        let previous = 0;
        // Straight to the element: a React render per frame would be wasted work.
        const follow = (now: number) => {
            const factor = 1 - Math.pow(1 - CURSOR_LERP_BASE, (previous ? now - previous : FRAME) / FRAME);
            previous = now;
            at.x += (mouse.x - at.x) * factor;
            at.y += (mouse.y - at.y) * factor;
            bead.current!.style.transform = `translate3d(${at.x}px, ${at.y}px, 0) translate(-50%, -50%)`;
            frame = requestAnimationFrame(follow);
        };
        let frame = requestAnimationFrame(follow);
        return () => {
            cancelAnimationFrame(frame);
            document.documentElement.classList.remove("custom-cursor-active");
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("mouseup", onUp);
        };
    }, []);

    return (
        <div ref={bead} id="custom-cursor" className={clsx(interactive && "interactive", pressed && "active-click")}>
            <div className="cursor-glow" />
        </div>
    );
}

const never = () => () => { };

/** Replaces the pointer where there is a mouse. Left out of the prerendered page, which cannot know. */
export function CustomCursor() {
    const mouse = useSyncExternalStore(never, () => !window.matchMedia("(pointer: coarse)").matches, () => false);
    return mouse && <Cursor />;
}
