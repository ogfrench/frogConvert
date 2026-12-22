import "./CategoryTabs.css";
import { clsx } from "clsx";
import { Button } from "../ui/button.tsx";

export interface TabChoice {
    value: string;
    label: string;
    hidden?: boolean;
}

/** The row of pills above a card. */
export function TabBar({ id, label, attribute, choices, current, hidden, onPick }: {
    id: string; label: string;
    /** The data attribute that carries each pill's value. */
    attribute: "data-category" | "data-accept";
    choices: TabChoice[]; current: string; hidden?: boolean; onPick: (value: string) => void;
}) {
    return (
        <nav id={id} className="tab-bar entrance d4" aria-label={label} style={hidden ? { display: "none" } : undefined}>
            {choices.map(c => (
                // index.html un-hides the saved filter's pills before this code arrives.
                <Button key={c.value} variant="plain" {...{ [attribute]: c.value }} suppressHydrationWarning
                    className={clsx("cat-tab", c.value === current && "active", c.hidden && "tab-hidden")}
                    aria-pressed={c.value === current} onClick={() => onPick(c.value)}>{c.label}</Button>
            ))}
        </nav>
    );
}
