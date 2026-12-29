import { open, mkdir, stat } from "fs/promises";
import { constants, lstatSync, realpathSync } from "fs";
import { basename, dirname, resolve as resolvePath, relative as relativePath, isAbsolute, sep } from "path";
import { z } from "zod";
import type { CoreSourceFile } from "../../tools/types.ts";

export interface FileInputRef {
    filePath?: string;
    base64Bytes?: string;
    fileName?: string;
}

/** Shared zod schema for the FileInputRef shape used by every PDF MCP tool. */
export const fileInputSchema = z.object({
    filePath: z.string().optional(),
    base64Bytes: z.string().optional(),
    fileName: z.string().optional(),
});

/**
 * Thrown for caller-supplied input that fails validation. Catch-alls in API
 * routes and MCP tools surface its message verbatim instead of normalising it,
 * because validation strings (e.g. "fileName required", "sourceIndex N out of
 * range") are part of the developer-facing contract.
 */
export class ValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ValidationError";
    }
}

export class UploadLimitError extends ValidationError {}
export class UploadLimitConfigurationError extends ValidationError {}

export interface UploadLimit {
    maxMb: number;
    maxBytes: number;
}

export function getUploadLimit(): UploadLimit {
    const raw = process.env.MAX_UPLOAD_MB ?? "4096";
    const maxMb = Number(raw);
    const maxBytes = Math.floor(maxMb * 1024 * 1024);
    if (!raw.trim() || !Number.isFinite(maxMb) || maxMb < 0 || !Number.isSafeInteger(maxBytes)
        || !Number.isSafeInteger(Math.ceil(maxBytes / 3) * 4 + 65536)) {
        throw new UploadLimitConfigurationError("Invalid MAX_UPLOAD_MB configuration");
    }
    return { maxMb, maxBytes };
}

export function enforceSize(byteLength: number, limit: UploadLimit, remaining = limit.maxBytes) {
    if (!Number.isSafeInteger(byteLength) || byteLength < 0 || byteLength > remaining) {
        throw new UploadLimitError(`${remaining < limit.maxBytes ? "Payload" : "File"} too large (max ${limit.maxMb} MB)`);
    }
}

export interface Base64Measurement {
    byteLength: number;
    whitespace: boolean;
}

/** Validate and count decoded bytes without making a normalized string or output buffer. */
export function measureBase64(value: string, limit: UploadLimit, remaining = limit.maxBytes): Base64Measurement {
    if (typeof value !== "string") throw new ValidationError("base64Bytes must be a string");
    let chars = 0;
    let padding = 0;
    let whitespace = false;
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
            (code >= 48 && code <= 57) || code === 43 || code === 47 || code === 45 || code === 95) {
            if (padding) throw new ValidationError("Invalid base64Bytes encoding");
            chars++;
            // Every complete byte implied by these characters must fit the remaining budget.
            if (Math.floor(chars * 3 / 4) > remaining) enforceSize(Math.floor(chars * 3 / 4), limit, remaining);
        } else if (code === 61) {
            if (++padding > 2) throw new ValidationError("Invalid base64Bytes encoding");
        } else if (/\s/.test(value[i])) whitespace = true;
        else throw new ValidationError("Invalid base64Bytes encoding");
    }
    const remainder = chars % 4;
    if (remainder === 1 || (padding && (remainder === 0 || padding !== 4 - remainder))) {
        throw new ValidationError("Invalid base64Bytes encoding");
    }
    const byteLength = Math.floor(chars * 3 / 4);
    enforceSize(byteLength, limit, remaining);
    return { byteLength, whitespace };
}

/** Call only with a measurement of this immutable string. */
export function decodeBase64(value: string, measurement: Base64Measurement): Uint8Array {
    const buf = Buffer.from(measurement.whitespace ? value.replace(/\s+/g, "") : value, "base64");
    if (buf.byteLength !== measurement.byteLength) throw new ValidationError("Invalid base64Bytes encoding");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Containment check for caller-supplied absolute paths.
 *
 * When FROGCONVERT_SANDBOX_ROOT is set, every filePath / outputFilePath /
 * outputDir passed into an API route must resolve to a location inside that
 * root. This is defense-in-depth against DNS-rebinding or otherwise-untrusted
 * clients reaching the local API, combined with the Origin/Host check in
 * src/api/index.ts.
 *
 * When FROGCONVERT_SANDBOX_ROOT is unset the check is a no-op so existing
 * workflows (e.g. agents passing absolute paths outside cwd) keep working.
 */
function isWithinRoot(root: string, candidate: string): boolean {
    const rel = relativePath(root, candidate);
    return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

export function enforceSandboxedPath(inputPath: string): string {
    const root = process.env.FROGCONVERT_SANDBOX_ROOT;
    if (!root) return inputPath;

    const lexicalRoot = resolvePath(root);
    let realRoot: string;
    try {
        realRoot = realpathSync(lexicalRoot);
    } catch {
        throw new ValidationError("FROGCONVERT_SANDBOX_ROOT does not exist");
    }
    const requested = isAbsolute(inputPath)
        ? resolvePath(inputPath)
        : resolvePath(lexicalRoot, inputPath);

    if (!isWithinRoot(lexicalRoot, requested)) {
        throw new ValidationError("Path escapes FROGCONVERT_SANDBOX_ROOT");
    }

    // Validate the nearest existing ancestor, not only the lexical path:
    // an existing symlinked directory or file must not cross the root.
    // New output folders do not yet exist, so walk upward to the first one.
    let existing = requested;
    while (true) {
        try {
            lstatSync(existing);
            break;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            const parent = dirname(existing);
            if (parent === existing) {
                throw new ValidationError("Path escapes FROGCONVERT_SANDBOX_ROOT");
            }
            existing = parent;
        }
    }
    let realExisting: string;
    try {
        realExisting = realpathSync(existing);
    } catch {
        throw new ValidationError("Path escapes FROGCONVERT_SANDBOX_ROOT through a symlink");
    }
    if (!isWithinRoot(realRoot, realExisting)) {
        throw new ValidationError("Path escapes FROGCONVERT_SANDBOX_ROOT through a symlink");
    }
    return requested;
}

/**
 * Write a caller-supplied output path, creating its folder first. A missing
 * folder otherwise surfaced as ENOENT, which the tools reported as the generic
 * "Something went wrong while converting" (HTTP 400 on REST) - after the
 * conversion had already succeeded.
 */
export async function writeOutput(path: string, bytes: Uint8Array): Promise<void> {
    const safePath = enforceSandboxedPath(path);
    await mkdir(dirname(safePath), { recursive: true });
    // Re-check after directory creation, which can expose an existing symlink
    // parent that did not exist when the caller validated its output path.
    enforceSandboxedPath(safePath);
    // With sandboxing enabled, O_NOFOLLOW rejects a final-component symlink swap
    // on POSIX. Parent-directory races still require filesystem/OS isolation.
    const noFollow = process.env.FROGCONVERT_SANDBOX_ROOT && process.platform !== "win32"
        ? (constants.O_NOFOLLOW ?? 0) : 0;
    const flags = constants.O_WRONLY | constants.O_CREAT | noFollow |
        (process.env.FROGCONVERT_DENY_OVERWRITE === "1" ? constants.O_EXCL : constants.O_TRUNC);
    const handle = await open(safePath, flags, 0o600);
    try {
        await handle.writeFile(bytes);
    } finally {
        await handle.close();
    }
}

function rejectWindowsDevicePath(path: string) {
    if (process.platform !== "win32") return;
    const normalized = path.replace(/\//g, "\\");
    // Win32 device namespaces and both local and remote named pipes are not
    // regular files. Keep legitimate extended drive and UNC paths.
    if (/^\\\\\.\\/i.test(normalized) ||
        (/^\\\\\?\\/i.test(normalized) && !/^\\\\\?\\(?:[A-Z]:\\|UNC\\)/i.test(normalized)) ||
        /^\\\\(?:\?\\UNC\\)?[^\\]+\\pipe(?:\\|$)/i.test(normalized) ||
        /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])(?:[. :]|$)/i.test(basename(normalized))) {
        throw new ValidationError("Input must be a regular file");
    }
}

async function openInput(path: string) {
    rejectWindowsDevicePath(path);
    const safePath = enforceSandboxedPath(path);
    // Check before open, so a known FIFO/device is never opened just to stat
    // it. The descriptor check below is authoritative after a path race.
    if (!(await stat(safePath)).isFile()) throw new ValidationError("Input must be a regular file");
    const noFollow = process.env.FROGCONVERT_SANDBOX_ROOT && process.platform !== "win32"
        ? (constants.O_NOFOLLOW ?? 0) : 0;
    // On POSIX a FIFO swapped into the path cannot block open while waiting
    // for a writer. Windows does not expose O_NONBLOCK.
    const nonBlocking = process.platform !== "win32" ? (constants.O_NONBLOCK ?? 0) : 0;
    return { safePath, handle: await open(safePath, constants.O_RDONLY | noFollow | nonBlocking) };
}

async function regularFileSize(handle: Awaited<ReturnType<typeof open>>): Promise<number> {
    const info = await handle.stat();
    if (!info.isFile()) throw new ValidationError("Input must be a regular file");
    return info.size;
}

/** Read no more than the remaining budget plus a one-byte overflow probe. */
async function readBoundedFile(handle: Awaited<ReturnType<typeof open>>, limit: UploadLimit, remaining: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, remaining - total + 1));
        let filled = 0;
        // A short read is not necessarily EOF. Fill this buffer before making
        // another, so repeated short reads cannot amplify retained memory.
        while (filled < chunk.length) {
            const { bytesRead } = await handle.read(chunk, filled, chunk.length - filled, null);
            if (bytesRead === 0) {
                if (filled) chunks.push(chunk.subarray(0, filled));
                return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, total + filled);
            }
            filled += bytesRead;
            enforceSize(total + filled, limit, remaining);
        }
        chunks.push(chunk);
        total += filled;
    }
}

async function measureInput(input: FileInputRef, limit: UploadLimit, remaining: number): Promise<number> {
    if (input.filePath) {
        const { handle } = await openInput(input.filePath);
        try {
            const size = await regularFileSize(handle);
            enforceSize(size, limit, remaining);
            return size;
        } finally {
            await handle.close();
        }
    }
    if (!input.base64Bytes) throw new ValidationError("Input must have filePath or base64Bytes");
    if (!input.fileName) throw new ValidationError("fileName required when using base64Bytes");
    return measureBase64(input.base64Bytes, limit, remaining).byteLength;
}

export async function resolveBytes(input: FileInputRef, limit = getUploadLimit(), remaining = limit.maxBytes): Promise<{ bytes: Uint8Array; name: string }> {
    if (input.filePath) {
        const { safePath, handle } = await openInput(input.filePath);
        try {
            enforceSize(await regularFileSize(handle), limit, remaining);
            const buf = await readBoundedFile(handle, limit, remaining);
            const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
            return { bytes, name: input.fileName ?? basename(safePath) };
        } finally {
            await handle.close();
        }
    }
    if (!input.base64Bytes) throw new ValidationError("Input must have filePath or base64Bytes");
    if (!input.fileName) throw new ValidationError("fileName required when using base64Bytes");
    const measurement = measureBase64(input.base64Bytes, limit, remaining);
    return { bytes: decodeBase64(input.base64Bytes, measurement), name: input.fileName };
}

/** Check the aggregate budget before reading or decoding any file, then recheck on each read. */
export async function resolveBatchBytes(inputs: FileInputRef[], limit = getUploadLimit()): Promise<{ bytes: Uint8Array; name: string }[]> {
    let remaining = limit.maxBytes;
    for (const input of inputs) remaining -= await measureInput(input, limit, remaining);
    remaining = limit.maxBytes;
    const resolved = [];
    for (const input of inputs) {
        const item = await resolveBytes(input, limit, remaining);
        remaining -= item.bytes.byteLength;
        resolved.push(item);
    }
    return resolved;
}

export async function buildSourceFiles(inputs: FileInputRef[], limit = getUploadLimit()): Promise<CoreSourceFile[]> {
    const resolved = await resolveBatchBytes(inputs, limit);
    return resolved.map((r, id) => ({ id, name: r.name, bytes: r.bytes }));
}

export function stripExt(name: string): string {
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(0, dot) : name;
}
