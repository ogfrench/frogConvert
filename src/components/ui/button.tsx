import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

/** shadcn's Button. The variants are the app's own classes, so the tokens stay the single source of style. */
const buttonVariants = cva("", {
    variants: {
        variant: {
            default: "btn-primary",
            secondary: "btn-secondary",
            close: "close-btn",
            icon: "icon-btn",
            /** Styled by the class or container it sits in. */
            plain: "",
        },
        size: { default: "", md: "", lg: "" },
    },
    compoundVariants: [
        { variant: "close", size: "md", class: "close-btn-md" },
        { variant: "close", size: "lg", class: "close-btn-lg" },
    ],
    defaultVariants: { variant: "default", size: "default" },
});

export function Button({ className, variant, size, asChild = false, ...props }:
    ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
    const Comp = asChild ? Slot : "button";
    return <Comp data-slot="button" type={asChild ? undefined : "button"}
        className={buttonVariants({ variant, size, className }) || undefined} {...props} />;
}
