import { UnsupportedOutputError } from "../core/FormatHandler/UnsupportedOutputError.ts";

/**
 * canvas.toBlob that refuses a stand-in. A browser that cannot encode the type
 * (WebKit and WebP) hands back a PNG instead of failing.
 */
export function canvasEncode(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (!blob) return reject("Canvas output failed");
            if (blob.type !== mime) return reject(new UnsupportedOutputError(`This browser cannot write ${mime}`));
            blob.arrayBuffer().then(buf => resolve(new Uint8Array(buf)), reject);
        }, mime, quality);
    });
}
