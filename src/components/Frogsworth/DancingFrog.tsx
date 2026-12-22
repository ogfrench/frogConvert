import { useEffect, useState } from "react";

const BASE_FRAME = "ദ്ദി₍𝄐⩌𝄐₎";
const FROG_FRAMES = [
    "/₍𝄐⩌𝄐₎/",
    "ヽ₍𝄐⩌𝄐₎ﾉ",
    "ﾉ₍𝄐⩌𝄐₎ヽ",
    "₍𝄐⩌𝄐₎",
    "₍𝄐-𝄐₎",
    "\\₍𝄐⩌𝄐₎/",
    "/₍𝄐~𝄐₎/",
    "₍𝄐~𝄐₎",
];

/** The frog on a finished job. It dances, crossfading between two layers, while hovered. */
export function DancingFrog() {
    const [dancing, setDancing] = useState(false);
    const [{ layers, front }, setFrog] = useState({ layers: [BASE_FRAME, BASE_FRAME], front: 0 });

    useEffect(() => {
        if (!dancing) return;
        const show = (text: string) => setFrog(({ layers, front }) =>
            ({ layers: layers.map((t, i) => i === front ? t : text), front: 1 - front }));
        let frame = 0;
        const timer = setInterval(() => {
            frame = (frame + 1) % FROG_FRAMES.length;
            show(FROG_FRAMES[frame]);
        }, 700);
        return () => {
            clearInterval(timer);
            show(BASE_FRAME);
        };
    }, [dancing]);

    return (
        <div className="dancing-frog" onMouseEnter={() => setDancing(true)} onMouseLeave={() => setDancing(false)}>
            {layers.map((text, i) => <span key={i} style={{ opacity: i === front ? 1 : 0 }}>{text}</span>)}
        </div>
    );
}
