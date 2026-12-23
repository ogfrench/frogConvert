import type { ComponentProps } from "react";

/** shadcn's Input: a native input that takes its look from the app's classes. */
export function Input({ type = "text", ...props }: ComponentProps<"input">) {
    return <input data-slot="input" type={type} {...props} />;
}
