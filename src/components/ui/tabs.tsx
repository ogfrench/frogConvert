import type { ComponentProps, MouseEvent } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { clsx } from "clsx";

/** shadcn's Tabs, styled by the app's pill classes. */
export const Tabs = TabsPrimitive.Root;

// On a press Radix focuses the tab from script, which draws the keyboard focus
// ring. Left alone, the browser focuses it without one and Radix picks it then.
const focusNatively = (e: MouseEvent) => { if (e.button === 0 && !e.ctrlKey) e.stopPropagation(); };

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
    return <TabsPrimitive.List data-slot="tabs-list" className={clsx("tab-bar", className)} onMouseDownCapture={focusNatively} {...props} />;
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
    return <TabsPrimitive.Trigger data-slot="tabs-trigger" className={clsx("cat-tab", className)} {...props} />;
}
