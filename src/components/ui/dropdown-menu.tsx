/** shadcn's DropdownMenu on Radix. Each menu's own class or id styles it. */
import type { ComponentProps } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";

export const DropdownMenu = Menu.Root;

export const DropdownMenuTrigger = (props: ComponentProps<typeof Menu.Trigger>) =>
    <Menu.Trigger data-slot="dropdown-menu-trigger" {...props} />;

/** Rendered in place, not in a portal, so a menu shares the stacking and styles of the bar it hangs from. */
export const DropdownMenuContent = ({ sideOffset = 8, ...props }: ComponentProps<typeof Menu.Content>) =>
    <Menu.Content data-slot="dropdown-menu-content" sideOffset={sideOffset} loop {...props} />;

export const DropdownMenuItem = (props: ComponentProps<typeof Menu.Item>) =>
    <Menu.Item data-slot="dropdown-menu-item" {...props} />;
