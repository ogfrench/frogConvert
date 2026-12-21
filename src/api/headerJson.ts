/**
 * JSON for an HTTP header value. Headers are Latin-1 at best, and a filename
 * like `報告.pdf` made `new Response` throw. `\uXXXX` escapes keep the value
 * plain ASCII and still parse with an ordinary `JSON.parse`.
 */
export function headerJson(value: unknown): string {
    return JSON.stringify(value).replace(
        /[\u007f-\uffff]/g,
        c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
    );
}
