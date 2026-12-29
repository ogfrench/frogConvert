import type { FormatHandler, QualityPreset } from "../../core/FormatHandler/FormatHandler.ts";
import type { TraversionGraph } from "../../core/TraversionGraph/TraversionGraph.ts";
import { convertForAgents } from "../../mcp/core/convert.ts";
import { headerJson } from "../headerJson.ts";
import mime from "mime";
import { getUploadLimit, enforceSize, measureBase64, decodeBase64 } from "../../mcp/core/fileInput.ts";
import { checkDeclaredBody, readJsonBody, readMultipartBody, inputErrorResponse } from "../limitedBody.ts";

function parseQuality(raw: unknown): QualityPreset | undefined {
    if (raw === "low" || raw === "medium" || raw === "high" || raw === "lossless") return raw;
    return undefined;
}

async function runConversion(
    handlers: FormatHandler[],
    graph: TraversionGraph,
    fileName: string,
    bytes: Uint8Array,
    inputMime: string,
    inputExt: string,
    outputMime: string,
    outputExt: string,
    quality?: QualityPreset,
    allHandlers?: FormatHandler[]
) {
    // Shared with MCP convert_file, so the two surfaces cannot drift again.
    return convertForAgents({ handlers, graph, allHandlers, fileName, bytes, inputMime, inputExt, outputMime, outputExt, quality });
}

const QUALITY_ERROR = "Invalid 'quality'. Use 'low', 'medium', 'high' or 'lossless'.";

export async function handleConvert(
    req: Request,
    handlers: FormatHandler[],
    graph: TraversionGraph,
    allHandlers?: FormatHandler[]
): Promise<Response> {
    try {
        const limit = getUploadLimit();
        const contentType = req.headers.get("content-type") ?? "";
        checkDeclaredBody(req, limit, contentType.includes("application/json"));

        if (contentType.includes("multipart/form-data")) {
            const formData = await readMultipartBody(req, limit);

            const file = formData.get("file");
            const outputMime = formData.get("outputMime");
            const outputExt = formData.get("outputExt");
            const qualityRaw = formData.get("quality");
            const quality = parseQuality(qualityRaw);
            if (qualityRaw !== null && quality === undefined) return Response.json({ error: QUALITY_ERROR }, { status: 400 });

            if (!(file instanceof File)) {
                return Response.json({ error: "Missing 'file' field (must be a file upload)" }, { status: 400 });
            }
            if (typeof outputMime !== "string" || !outputMime || typeof outputExt !== "string" || !outputExt) {
                return Response.json({ error: "Missing 'outputMime' or 'outputExt' fields" }, { status: 400 });
            }

            enforceSize(file.size, limit);

            const fileName = file.name;
            const ext = fileName.includes(".") ? fileName.split(".").pop()! : "";
            const detectedMime = mime.getType(fileName) || "application/octet-stream";
            const bytes = new Uint8Array(await file.arrayBuffer());
            enforceSize(bytes.byteLength, limit);

            const result = await runConversion(handlers, graph, fileName, bytes, detectedMime, ext, outputMime, outputExt, quality, allHandlers);
            if ("error" in result) {
                return Response.json({ error: result.error }, { status: result.status });
            }

            // Return the first file as a binary download; extra files returned as JSON attachment list
            const first = result.files[0];
            const outMime = mime.getType(first.name) || outputMime;
            return new Response(first.bytes as unknown as BodyInit, {
                headers: {
                    "Content-Type": outMime,
                    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(first.name)}`,
                    ...(result.files.length > 1
                        ? { "X-Extra-Files": headerJson(result.files.slice(1).map(f => f.name)) }
                        : {}),
                    // A binary body has no room for them, so the warnings ride in a
                    // header (e.g. that a PDF is made of pictures).
                    ...(result.warnings.length > 0
                        ? { "X-Warnings": encodeURIComponent(JSON.stringify(result.warnings)) }
                        : {})
                }
            });
        }

        if (contentType.includes("application/json")) {
            const body = await readJsonBody(req, limit);
            const { fileName, base64Bytes, inputMime, inputExt, outputMime, outputExt, quality: qualityRaw } = body;
            if (typeof fileName !== "string" || !fileName || typeof base64Bytes !== "string" || !base64Bytes ||
                typeof inputMime !== "string" || !inputMime || typeof inputExt !== "string" || !inputExt ||
                typeof outputMime !== "string" || !outputMime || typeof outputExt !== "string" || !outputExt) {
                return Response.json(
                    { error: "Body must include string fields: fileName, base64Bytes, inputMime, inputExt, outputMime, outputExt" },
                    { status: 400 }
                );
            }

            const quality = parseQuality(qualityRaw);
            if (qualityRaw !== undefined && quality === undefined) return Response.json({ error: QUALITY_ERROR }, { status: 400 });
            const bytes = decodeBase64(base64Bytes, measureBase64(base64Bytes, limit));

            const result = await runConversion(handlers, graph, fileName, bytes, inputMime, inputExt, outputMime, outputExt, quality, allHandlers);
            if ("error" in result) {
                return Response.json({ error: result.error }, { status: result.status });
            }

            // Warnings were dropped here while MCP returned them, so an agent on
            // REST was told nothing when a PDF came out as pictures.
            const output = result.files.map(f => ({
                fileName: f.name,
                base64Bytes: Buffer.from(f.bytes).toString("base64"),
                ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
            }));
            return Response.json(output);
        }

        return Response.json(
            { error: "Content-Type must be 'multipart/form-data' or 'application/json'" },
            { status: 415 }
        );
    } catch (error) {
        const response = inputErrorResponse(error);
        if (response) return response;
        throw error;
    }
}
