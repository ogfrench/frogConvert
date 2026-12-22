/** What the format picker lists, as data. No DOM here. */
import type { FileFormat } from "../../core/FormatHandler/FormatHandler.ts";
import { formatToIdentifier } from "../../core/TraversionGraph/TraversionGraph.ts";
import { CATEGORY_LABELS, formatDisplayName, getFormatCategory, isFormatVisible, type FormatMode } from "../store/store.ts";

const CATEGORY_ORDER = ["image", "audio", "video", "document", "data", "archive", "font", "code", "other"];

export type FormatRow =
    | { kind: "header"; key: string; text: string; variant?: "unavailable" | "divider" }
    | { kind: "option"; key: string; index: number; text: string; unavailable: boolean; tier?: "Core" | "Core+" | "All" }
    | { kind: "empty"; key: string; text: string };

export type FormatListModel =
    | { state: "loading" }
    | { state: "ready"; rows: FormatRow[]; loadingMore: boolean };

export interface FormatListInput {
    options: ReadonlyArray<{ format: FileFormat }>;
    category: string;
    query: string;
    mode: FormatMode;
    /** Identifiers the chosen source can reach, or null before one is chosen. */
    reachable: ReadonlySet<string> | null;
    sourceExtension: string | null;
    loadingMore: boolean;
}

interface Item { index: number; text: string }

export function buildFormatList(input: FormatListInput): FormatListModel {
    const { options, category, mode, reachable, sourceExtension, loadingMore } = input;
    const q = input.query.trim().toLowerCase();
    const searching = q.length > 0;
    if (options.length === 0) return { state: "loading" };

    const groups = new Map<string, Item[]>();
    const seen = new Set<string>();
    for (let index = 0; index < options.length; index++) {
        const { format } = options[index];
        if (!format.mime || !format.to) continue;
        const cat = getFormatCategory(format);
        // A search looks at everything, whatever the tier or the tab.
        if (!searching && !isFormatVisible(format, mode)) continue;
        if (!searching && category && cat !== category) continue;
        if (searching && ![formatDisplayName(format), format.format, format.extension, CATEGORY_LABELS[cat] || cat,
            ...(Array.isArray(format.category) ? format.category : format.category ? [format.category] : [])]
            .some(value => value.toLowerCase().includes(q))) continue;
        const key = `${cat}::${format.mime}::${format.format}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (!groups.has(cat)) groups.set(cat, []);
        groups.get(cat)!.push({ index, text: formatDisplayName(format) });
    }

    const rows: FormatRow[] = [];
    const showHeaders = searching || !category;
    const source = sourceExtension ? sourceExtension.toUpperCase() : "this file";

    const option = (item: Item, unavailable: boolean): FormatRow => {
        const { format } = options[item.index];
        const tier = !searching ? undefined
            : isFormatVisible(format, "core") ? "Core" : isFormatVisible(format, "plus") ? "Core+" : "All";
        return { kind: "option", key: `o${item.index}`, index: item.index, text: item.text, unavailable, tier };
    };

    const unavailableByCat = new Map<string, Item[]>();
    let anyAvailable = false;

    for (const cat of CATEGORY_ORDER) {
        const items = groups.get(cat);
        if (!items?.length) continue;
        const available: Item[] = [];
        const unavailable: Item[] = [];
        for (const item of items) {
            const ok = !reachable || reachable.has(formatToIdentifier(options[item.index].format));
            (ok ? available : unavailable).push(item);
        }
        if (unavailable.length) unavailableByCat.set(cat, unavailable);
        if (!available.length) continue;
        anyAvailable = true;
        if (showHeaders) rows.push({ kind: "header", key: `h${cat}`, text: CATEGORY_LABELS[cat] || cat });
        for (const item of available) rows.push(option(item, false));
    }

    if (reachable && !anyAvailable && unavailableByCat.size > 0) {
        rows.push({
            kind: "empty", key: "none", text: searching
                ? `No matching formats are available from ${source}. Try a different search.`
                : `Conversions from ${source} aren't available yet. Try a different source file.`,
        });
    }

    if (unavailableByCat.size > 0) {
        rows.push({ kind: "header", key: "divider", variant: "divider", text: `Not available from ${source}` });
        for (const cat of CATEGORY_ORDER) {
            const items = unavailableByCat.get(cat);
            if (!items) continue;
            if (showHeaders) rows.push({ kind: "header", key: `u${cat}`, variant: "unavailable", text: CATEGORY_LABELS[cat] || cat });
            for (const item of items) rows.push(option(item, true));
        }
    }

    if (searching && !anyAvailable && unavailableByCat.size === 0) {
        rows.push({ kind: "empty", key: "nomatch", text: loadingMore ? "Still loading formats…" : "No matching formats." });
    }

    return { state: "ready", rows, loadingMore };
}
