import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { CompressOutcome } from "../../core/compression/compressBatch.ts";
import { formatBytes, shortenFileName } from "../utils/index.ts";
import { summarize, REASON_COPY } from "./resultsSummary.ts";

function ResultRow({ result: r }: { result: CompressOutcome }) {
    return (
        <li className={`cw-res-row ${r.shrunk ? "shrunk" : "kept"}`}>
            <span className="cw-row-name" title={r.name}>{shortenFileName(r.name, 36)}</span>
            <span className="cw-res-detail">
                <span className="cw-res-from">{formatBytes(r.originalSize)}</span>
                {r.shrunk ? (
                    <>
                        <span className="cw-res-arrow" aria-hidden="true">→</span>
                        <span className="cw-res-to">{formatBytes(r.bytes.byteLength)}</span>
                        <span className="cw-res-pct">−{Math.round((1 - r.bytes.byteLength / r.originalSize) * 100)}%</span>
                    </>
                ) : (
                    <span className="cw-res-note">{REASON_COPY[r.reason ?? "no-gain"] ?? "unchanged"}</span>
                )}
            </span>
        </li>
    );
}

function CompressResults({ results }: { results: CompressOutcome[] }) {
    const s = summarize(results);
    return (
        <div className="cw-results-card">
            <div className="cw-results-head" role="status" aria-live="polite" aria-atomic="true">
                <p className="cw-results-headline">
                    {s.headline}
                    {s.percent && <> <span className="cw-pct">{s.percent}</span></>}
                </p>
                <p className="cw-results-sub">{s.sub}</p>
                {/* A degraded engine ran: stated plainly, not folded into the saving. */}
                {s.warnings.map(w => <p key={w} className="cw-results-warning">{w}</p>)}
                {s.stubbornPdf && (
                    <p className="cw-results-note">
                        That PDF didn't get smaller. Either it's mostly text, which is fonts and vector shapes rather than images,
                        or its images are already stored in a format this level would have had to make bigger. Trying a different
                        level is worth a go: on some documents <b>High quality</b> saves more than <b>Smallest file</b>.
                    </p>
                )}
            </div>
            <ul className="cw-results-list">
                {s.rows.map((r, i) => <ResultRow key={i} result={r} />)}
                {s.hidden > 0 && <li className="cw-res-more">and {s.hidden} more file{s.hidden === 1 ? "" : "s"}</li>}
            </ul>
        </div>
    );
}

/** A filled node, ready to hand to the popup. */
export function resultsNode(results: CompressOutcome[]): HTMLElement {
    const node = document.createElement("div");
    const root = createRoot(node);
    flushSync(() => root.render(<CompressResults results={results} />));
    return node;
}
