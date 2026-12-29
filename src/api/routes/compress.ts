import type { FormatHandler, QualityPreset } from "../../core/FormatHandler/FormatHandler.ts";
import { compressForAgents, type AgentCompressInput } from "../../core/compression/compressForAgents.ts";
import { compressInBrowser } from "../compressInBrowser.ts";
import { headerJson } from "../headerJson.ts";
import mime from "mime";
import { getUploadLimit, enforceSize, measureBase64, decodeBase64, type Base64Measurement } from "../../mcp/core/fileInput.ts";
import { checkDeclaredBody, readJsonBody, readMultipartBody, inputErrorResponse } from "../limitedBody.ts";

/**
 * `POST /compress` - make a file smaller without changing what it is.
 *
 * ## Why this is not `POST /convert` with the same format twice
 *
 * That was the documented approach and it never worked. A same-format request
 * resolves to a **zero-hop path** through the conversion graph, and the runner
 * is `for (let i = 1; i < path.length; i++)` - so it executes no steps and
 * returns the input untouched. Measured before this endpoint existed: a 10 MB
 * image-heavy PDF came back byte-identical at every quality preset, while the
 * browser shrank the same file by 89%.
 *
 * Compression is a different question from conversion - "same thing, fewer
 * bytes" rather than "different thing" - and it needs its own engine
 * selection, its own keep-threshold and its own vocabulary for "I could not
 * help with this one". The web UI reached the same conclusion when it grew a
 * separate Compress surface; this is that surface's API.
 *
 * ## Shape
 *
 * Multipart (`file`, optional `level`) or JSON (`fileName`, `base64Bytes`,
 * optional `level`). Multipart returns the bytes as a download with the report
 * in headers; JSON returns the report with base64 bytes, because a script that
 * posted JSON wants to read the outcome, not save a file.
 *
 * `level` is `auto` (default, matches the web UI), `high`, `medium` or `low`.
 * There is deliberately no `lossless`: as a compression level it can only mean
 * "do nothing".
 */

/** Compression levels, minus `lossless` - see the note above. */
function parseLevel(raw: unknown): QualityPreset | "auto" | null {
    if (raw === undefined || raw === null || raw === "") return "auto";
    if (raw === "auto" || raw === "low" || raw === "medium" || raw === "high") return raw;
    return null;
}

const LEVEL_ERROR = "Invalid 'level'. Use 'auto', 'high', 'medium' or 'low'.";

/**
 * A caller needs to know not just the bytes but whether anything happened, and
 * if not, why. `reason` uses the same vocabulary the UI shows.
 */
function reportFor(r: Awaited<ReturnType<typeof compressForAgents>>[number]) {
    const saved = r.originalSize - r.bytes.byteLength;
    return {
        name: r.name,
        originalSize: r.originalSize,
        compressedSize: r.bytes.byteLength,
        savedBytes: saved,
        savedPercent: r.originalSize > 0 ? Number(((saved / r.originalSize) * 100).toFixed(1)) : 0,
        shrunk: r.shrunk,
        ...(r.reason ? { reason: r.reason } : {}),
        ...(r.warning ? { warning: r.warning } : {}),
    };
}

export async function handleCompress(
    req: Request,
    handlers: FormatHandler[],
): Promise<Response> {
    try {
        const limit = getUploadLimit();
        const contentType = req.headers.get("content-type") ?? "";
        checkDeclaredBody(req, limit, contentType.includes("application/json"));

        if (contentType.includes("multipart/form-data")) {
            const formData = await readMultipartBody(req, limit);

            const raw = formData.get("file");
            const file = asUpload(raw);
            const level = parseLevel(formData.get("level") ?? undefined);
            if (!file) {
                return Response.json({ error: describeMissingUpload(raw) }, { status: 400 });
            }
            if (level === null) return Response.json({ error: LEVEL_ERROR }, { status: 400 });
            enforceSize(file.size, limit);
            const bytes = new Uint8Array(await file.arrayBuffer());
            enforceSize(bytes.byteLength, limit);
            const input = toInput(file.name, bytes);
            const [result] = await compressForAgents([input], { handlers, level, browserFallback: compressInBrowser });
            const report = reportFor(result);

            // The bytes are the payload; the report rides in a header so a caller
            // that only wanted a smaller file can ignore it, and one that needs to
            // know whether it shrank does not have to weigh the response itself.
            return new Response(result.bytes as unknown as BodyInit, {
                headers: {
                    "Content-Type": mime.getType(result.name) || "application/octet-stream",
                    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(result.name)}`,
                    "X-Compress-Report": headerJson(report),
                },
            });
        }

        if (contentType.includes("application/json")) {
            const body = await readJsonBody(req, limit);

            const level = parseLevel(body.level);
            if (level === null) return Response.json({ error: LEVEL_ERROR }, { status: 400 });

            // One file or many: a batch is the case the UI is built around, and a
            // script compressing a folder should not have to make N requests.
            if (body.files !== undefined && !Array.isArray(body.files)) {
                return Response.json({ error: "'files' must be an array" }, { status: 400 });
            }
            const rawFiles: unknown[] = Array.isArray(body.files)
                ? body.files
                : (body.fileName !== undefined && body.base64Bytes !== undefined ? [body] : []);
            if (!rawFiles.length) {
                return Response.json(
                    { error: "Body must include either 'fileName' and 'base64Bytes', or a 'files' array of them" },
                    { status: 400 },
                );
            }

            const prepared: { fileName: string; base64Bytes: string; measurement: Base64Measurement }[] = [];
            let remaining = limit.maxBytes;
            for (const raw of rawFiles) {
                if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
                    return Response.json({ error: "Each file must be an object" }, { status: 400 });
                }
                const { fileName, base64Bytes } = raw as Record<string, unknown>;
                if (typeof fileName !== "string" || !fileName || typeof base64Bytes !== "string") {
                    return Response.json({ error: "Each file needs string 'fileName' and 'base64Bytes'" }, { status: 400 });
                }
                const measurement = measureBase64(base64Bytes, limit, remaining);
                remaining -= measurement.byteLength;
                prepared.push({ fileName, base64Bytes, measurement });
            }
            // No decoded buffer is allocated until the whole batch fits the budget.
            const inputs = prepared.map(f => toInput(f.fileName, decodeBase64(f.base64Bytes, f.measurement)));

            const results = await compressForAgents(inputs, { handlers, level, browserFallback: compressInBrowser });
            return Response.json({
                level,
                files: results.map(r => ({
                    ...reportFor(r),
                    base64Bytes: Buffer.from(r.bytes).toString("base64"),
                })),
            });
        }

        return Response.json(
            { error: "Content-Type must be multipart/form-data or application/json" },
            { status: 415 },
        );
    } catch (error) {
        const response = inputErrorResponse(error);
        if (response) return response;
        throw error;
    }
}

/**
 * A form value that is a file, without `instanceof File`.
 *
 * `instanceof` compares against *this* realm's constructor, and the `File` a
 * multipart body is parsed into does not always come from it - Bun, undici and
 * jsdom each bring their own. What is actually required is a name and a way to
 * get the bytes, so that is what is checked. The realm the object came from is
 * not information worth acting on.
 */
/**
 * Say which of the two ways an upload can be unusable actually happened.
 *
 * "Missing 'file' field" was returned for both, and for a zero-byte upload it
 * is simply untrue - the field was there. Bun's multipart parser drops the
 * `filename` from a part with no content (measured: a 1-byte part arrives as
 * `name: "one.pdf"`, a 0-byte part as `name: undefined`), and the format is
 * derived from the name, so an empty file arrives unnameable rather than
 * absent. Telling the caller it was missing sends them to inspect their form
 * construction, where there is nothing to find.
 *
 * A 400 is still the right answer: with no name there is no extension, and
 * with no extension there is no format to route to an engine. What changes is
 * that the reply now names the real problem and points at the body shape that
 * handles this file correctly.
 */
function describeMissingUpload(value: unknown): string {
    const looksLikeUpload = !!value
        && typeof value === "object"
        && typeof (value as { arrayBuffer?: unknown }).arrayBuffer === "function";
    if (!looksLikeUpload) {
        return "Missing 'file' field (must be a file upload)";
    }
    return "The 'file' upload arrived without a filename, so its format cannot be "
        + "determined. A zero-byte file looks exactly like this over multipart. "
        + "Send a non-empty file, or use a JSON body ('fileName' and 'base64Bytes'), "
        + "which handles empty files and reports them as a 0% saving.";
}

function asUpload(value: unknown): { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> } | null {
    if (!value || typeof value !== "object") return null;
    const candidate = value as { name?: unknown; size?: unknown; arrayBuffer?: unknown };
    if (typeof candidate.arrayBuffer !== "function") return null;
    if (typeof candidate.name !== "string" || !candidate.name) return null;
    return value as { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> };
}

/** Derive the format from the filename, the same way the upload path does. */
function toInput(fileName: string, bytes: Uint8Array): AgentCompressInput {
    const extension = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
    return {
        name: fileName,
        bytes,
        mime: mime.getType(fileName) || "application/octet-stream",
        extension,
    };
}
