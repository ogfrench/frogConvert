import type { ReactNode } from "react";

export interface IconProps {
    /** Default 1em, so an icon follows the text beside it. */
    size?: string | number;
}

/** Lucide subset (ISC license, github.com/lucide-icons/lucide), inlined to avoid a dependency. */
const lucide = (paths: ReactNode) => ({ size = "1em" }: IconProps) => (
    <svg className="lucide" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" width={size} height={size}>{paths}</svg>
);

export const XIcon = lucide(<><path d="M18 6 6 18M6 6l12 12" /></>);
export const CheckIcon = lucide(<><path d="M20 6 9 17l-5-5" /></>);
export const InfoIcon = lucide(<><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></>);
export const AlertTriangleIcon = lucide(<><path d="m10.3 3.9-8.2 14.2a2 2 0 0 0 1.7 3h16.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" /></>);
export const CircleAlertIcon = lucide(<><circle cx="12" cy="12" r="10" /><path d="M12 8v4" /><path d="M12 16h.01" /></>);
export const PlusIcon = lucide(<><path d="M5 12h14M12 5v14" /></>);
export const RotateCwIcon = lucide(<><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></>);
export const RefreshCwIcon = lucide(<><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" /></>);
export const ArrowUpIcon = lucide(<><path d="m5 12 7-7 7 7" /><path d="M12 19V5" /></>);
export const ArrowDownIcon = lucide(<><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></>);
export const ChevronDownIcon = lucide(<><path d="m6 9 6 6 6-6" /></>);
export const MoreVerticalIcon = lucide(<><circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" /></>);
export const MoonIcon = lucide(<><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></>);
export const SunIcon = lucide(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" /></>);
