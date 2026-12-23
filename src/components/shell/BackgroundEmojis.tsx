import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useStore } from "../lib/useStore.ts";
import { initParallax } from "../AmbientBackground/AmbientBackground.ts";
import { appModeStore } from "./appMode.ts";
import type { AppMode } from "../../router.ts";

const EMOJIS: Record<AppMode, string[]> = {
    converter: ["🖼️", "📝", "🎵", "🎥", "📖", "📊", "🎨", "💻", "📦"],
    "pdf-editor": ["📄", "✂️", "💧", "🔗", "🗂️", "📑", "🔖", "👁️", "📓"],
    compress: ["🗜️", "📉", "🤏", "🧳", "🥫", "🫙", "🍃", "🪄", "🧽"],
};

/** Where each one floats, and when it starts. */
const PLACES: { at: CSSProperties; size: string; delay: string }[] = [
    { at: { top: "12%", left: "5%", animationDelay: "0.125s" }, size: "2.8rem", delay: "0s" },
    { at: { top: "25%", right: "15%", animationDelay: "0.25s" }, size: "3.5rem", delay: "-5s" },
    { at: { top: "68%", left: "10%", animationDelay: "0.375s" }, size: "3.5rem", delay: "-10s" },
    { at: { top: "55%", right: "8%", animationDelay: "0.5s" }, size: "4rem", delay: "-3s" },
    { at: { top: "80%", right: "20%", animationDelay: "0.625s" }, size: "3rem", delay: "-8s" },
    { at: { top: "35%", left: "18%", animationDelay: "0.75s" }, size: "3.5rem", delay: "-13s" },
    { at: { top: "10%", left: "40%", animationDelay: "0.875s" }, size: "3.5rem", delay: "-17s" },
    { at: { top: "85%", left: "45%", animationDelay: "1.8s" }, size: "3.5rem", delay: "-20s" },
    { at: { top: "5%", right: "35%", animationDelay: "1.125s" }, size: "3rem", delay: "-7s" },
];

const POP: Record<"rest" | "out" | "in", CSSProperties> = {
    rest: {},
    out: { animationPlayState: "paused", transition: "scale 0.2s ease-in", scale: "0" },
    in: { animationPlayState: "paused", transition: "scale 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)", scale: "1" },
};

/** The blurred emojis behind the page. A new workspace pops its own set in. */
export function BackgroundEmojis() {
    const mode = useStore(appModeStore);
    const box = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState<{ mode: AppMode; pop: keyof typeof POP }>({ mode: "converter", pop: "rest" });

    useEffect(() => initParallax(box.current!), []);

    useEffect(() => {
        if (mode === shown.mode && shown.pop === "rest") return;
        const next = { rest: [{ ...shown, pop: "out" }, 0], out: [{ mode, pop: "in" }, 200], in: [{ mode: shown.mode, pop: "rest" }, 350] } as const;
        const [state, after] = next[shown.pop];
        if (!after) { setShown(state); return; }
        const timer = setTimeout(() => setShown(state), after);
        return () => clearTimeout(timer);
    }, [mode, shown]);

    return (
        <div ref={box} id="bg-visuals" aria-hidden="true">
            {PLACES.map(({ at, size, delay }, i) => (
                <div key={i} className="bg-pop" style={at}>
                    <span style={{ fontSize: size, animationDelay: delay, ...POP[shown.pop] }}>{EMOJIS[shown.mode][i]}</span>
                </div>
            ))}
        </div>
    );
}
