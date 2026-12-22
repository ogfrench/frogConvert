/** Put an image into a thumbnail host. The host's children are never React's. */
export function setThumb(host: Element, src: string, opts?: { alt?: string; rotation?: number }): void {
    host.classList.remove("ws-skeleton");
    host.replaceChildren();
    const img = document.createElement("img");
    img.src = src;
    img.alt = opts?.alt ?? "";
    img.draggable = false;
    if (opts?.rotation) img.style.transform = `rotate(${opts.rotation}deg)`;
    host.appendChild(img);
}
