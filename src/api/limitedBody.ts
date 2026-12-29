import { UploadLimitError, UploadLimitConfigurationError, ValidationError, type UploadLimit } from "../mcp/core/fileInput.ts";

// The decoded aggregate is the input budget. A separate wire envelope permits
// base64's expansion and ordinary JSON/multipart framing, without trusting
// Content-Length or allocating an unbounded body before parsing it.
const FRAMING_BYTES = 65536;

export function wireLimit(limit: UploadLimit, json: boolean): number {
    return (json ? Math.ceil(limit.maxBytes / 3) * 4 : limit.maxBytes) + FRAMING_BYTES;
}

export function checkDeclaredBody(req: Request, limit: UploadLimit, json: boolean): void {
    if (Number(req.headers.get("content-length") ?? 0) > wireLimit(limit, json)) {
        throw new UploadLimitError(`Payload too large (max ${limit.maxMb} MB input)`);
    }
}

async function readBody(req: Request, limit: UploadLimit, json: boolean): Promise<unknown> {
    checkDeclaredBody(req, limit, json);
    const badBody = json ? "Invalid JSON body" : "Failed to parse multipart form data";
    if (!req.body) throw new ValidationError(badBody);
    const cap = wireLimit(limit, json);
    let read = 0;
    let exceeded = false;
    try {
        const stream = req.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                read += chunk.byteLength;
                if (read > cap) {
                    exceeded = true;
                    throw new UploadLimitError(`Payload too large (max ${limit.maxMb} MB input)`);
                }
                controller.enqueue(chunk);
            },
        }));
        const bounded = new Response(stream, { headers: { "content-type": req.headers.get("content-type") ?? "" } });
        return json ? await bounded.json() : await bounded.formData();
    } catch (error) {
        if (exceeded || error instanceof UploadLimitError) {
            throw new UploadLimitError(`Payload too large (max ${limit.maxMb} MB input)`);
        }
        throw new ValidationError(badBody);
    }
}

export async function readJsonBody(req: Request, limit: UploadLimit): Promise<Record<string, unknown>> {
    const body = await readBody(req, limit, true);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new ValidationError("Request body must be a JSON object");
    }
    return body as Record<string, unknown>;
}

export async function readMultipartBody(req: Request, limit: UploadLimit): Promise<FormData> {
    return await readBody(req, limit, false) as FormData;
}

export function inputErrorResponse(error: unknown): Response | undefined {
    if (error instanceof UploadLimitConfigurationError) return Response.json({ error: error.message }, { status: 500 });
    if (error instanceof UploadLimitError) return Response.json({ error: error.message }, { status: 413 });
    if (error instanceof ValidationError) return Response.json({ error: error.message }, { status: 400 });
}
