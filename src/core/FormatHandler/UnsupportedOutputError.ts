/**
 * This browser cannot write the format an engine offers. Not a failed attempt:
 * the router looks for another engine without spending its one retry.
 */
export class UnsupportedOutputError extends Error {
    override name = "UnsupportedOutputError";
}
