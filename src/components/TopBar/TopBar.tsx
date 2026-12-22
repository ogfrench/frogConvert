import { useEffect } from "react";
import { useStore } from "../lib/useStore.ts";
import { formatMode, type FormatMode } from "../store/store.ts";
import { appModeStore, APP_MODES } from "../shell/appMode.ts";
import type { AppMode } from "../../router.ts";
import { FORMAT_MODE_LABELS, chooseFormatMode } from "./formatMode.ts";
import { QUALITY_BINDINGS, chooseQuality } from "./quality.ts";
import { themeStore, setTheme } from "./theme.ts";
import { useMenus } from "./useMenus.ts";
import { TopMenu, TopMenuItem } from "./TopMenu.tsx";
import { useMobileMenu } from "./useMobileMenu.ts";
import Icon, { FILTER, MOON, THEME_SUN, PILL_SUN, SLIDERS, SHUFFLE, DOCUMENT, SHRINK } from "./icons.tsx";

export interface TopBarProps {
    /** Switch workspace; a no-op when it is already on screen. */
    onPickAppMode: (mode: AppMode) => void;
    /** The offered format list changed and needs repainting. */
    onFormatModeChanged: () => void;
}

const APP_MODE_INFO: Record<AppMode, { label: string; iconId: string; icon: React.ReactNode }> = {
    converter: { label: "Converter", iconId: "mode-icon-converter", icon: SHUFFLE },
    "pdf-editor": { label: "PDF Editor", iconId: "mode-icon-pdf", icon: DOCUMENT },
    compress: { label: "Compress", iconId: "mode-icon-compress", icon: SHRINK },
};

const FORMAT_MODES: { value: FormatMode; short: string; blurb: string }[] = [
    { value: "core", short: "Core", blurb: "The everyday ones" },
    { value: "plus", short: "Core+", blurb: "Adds data, fonts and extra media" },
    { value: "all", short: "All", blurb: "Everything frogConvert supports" },
];

/** Adds `.scrolled` to the header once the page has moved under it. */
function useScrolledHeader() {
    useEffect(() => {
        // Coalesced so a fast scroll toggles the class at most once per frame.
        let pending = false;
        const onScroll = () => {
            if (pending) return;
            pending = true;
            requestAnimationFrame(() => {
                pending = false;
                document.getElementById("top-bar")?.classList.toggle("scrolled", window.scrollY > 20);
            });
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);
}

export function TopBar({ onPickAppMode, onFormatModeChanged }: TopBarProps) {
    const appMode = useStore(appModeStore);
    const format = useStore(formatMode);
    const dark = useStore(themeStore);
    const binding = QUALITY_BINDINGS[appMode];
    const level = useStore(binding.store);
    const levelLabel = binding.choices.find(c => c.value === level)?.label ?? "Balanced";
    const menus = useMenus();
    const mobile = useMobileMenu();
    useScrolledHeader();

    const formatLabel = FORMAT_MODE_LABELS[format];
    const appLabel = APP_MODE_INFO[appMode].label;

    const pickFormat = (mode: FormatMode) => chooseFormatMode(mode, onFormatModeChanged);
    const pickLevel = (value: string) => chooseQuality(appMode, value);

    return (
        <>
            <a href="/" id="logo" className="clickable" aria-label="frogConvert home">
                <span className="logo-emoji" aria-hidden="true"><img src="/frog-emoji.webp" alt="" className="frog-emoji-img" width="128" height="128" /></span>
                <span className="logo-text">frogConvert</span>
            </a>
            <div id="top-controls" className={mobile.open ? "menu-open" : undefined}>
                <button id="hamburger-btn" title="Toggle menu" aria-label="Toggle menu" aria-expanded={mobile.open}
                    aria-controls="top-controls-menu" onClick={mobile.toggle}>
                    <span aria-hidden="true" />
                    <span aria-hidden="true" />
                    <span aria-hidden="true" />
                </button>
                <div id="top-controls-menu" role="dialog" aria-modal="true" aria-label="Settings menu"
                    className={appMode === "converter" ? undefined : "not-converter"}>
                    <div id="format-mode-picker">
                        <TopMenu id="format-mode-menu" label="Format filter" open={menus.open === "format"} onOpenChange={menus.setMenu("format")}
                            trigger={
                                <button id="mode-toggle" title={`Formats offered: ${formatLabel}`} aria-controls="format-mode-menu"
                                    aria-label={`Format filter: ${formatLabel}. Change`}>
                                    <Icon className="top-control-icon" size={16}>{FILTER}</Icon>
                                    <span id="mode-toggle-text">{formatLabel}</span>
                                </button>
                            }>
                            <p className="quality-menu-title">Formats offered</p>
                            {FORMAT_MODES.map(m => (
                                <TopMenuItem key={m.value} onSelect={() => pickFormat(m.value)}>
                                    <button className="quality-item" data-value={m.value} aria-current={m.value === format}>
                                        <span className="quality-item-label">{FORMAT_MODE_LABELS[m.value]}</span>
                                        <span className="quality-item-blurb">{m.blurb}</span>
                                    </button>
                                </TopMenuItem>
                            ))}
                        </TopMenu>
                    </div>
                    <button id="theme-toggle" title="Toggle theme" aria-label="Toggle colour theme" onClick={() => setTheme(!dark)}>
                        <Icon className="top-control-icon" size={16} aria-hidden="true">{dark ? THEME_SUN : MOON}</Icon>
                    </button>
                    <div id="quality-picker">
                        <TopMenu id="quality-menu" label={binding.title} open={menus.open === "quality"} onOpenChange={menus.setMenu("quality")}
                            trigger={
                                <button id="quality-toggle"
                                    title={binding.hint ? `${binding.title}: ${levelLabel}\n${binding.hint}` : `${binding.title}: ${levelLabel}`}
                                    aria-controls="quality-menu" aria-label={`${binding.title}: ${levelLabel}. Change`}>
                                    <Icon className="top-control-icon" size={16}>{SLIDERS}</Icon>
                                </button>
                            }>
                            <p className="quality-menu-title" id="quality-menu-title">{binding.title}</p>
                            {binding.choices.map(c => (
                                <TopMenuItem key={c.value} onSelect={() => pickLevel(c.value)}>
                                    <button type="button" className="quality-item" data-value={c.value} aria-current={c.value === level}>
                                        <span className="quality-item-label">{c.label}</span>
                                        <span className="quality-item-blurb">{c.blurb}</span>
                                    </button>
                                </TopMenuItem>
                            ))}
                        </TopMenu>
                    </div>
                    <div id="app-mode-picker">
                        {/* The trigger shows where you are; the menu shows where you can go. */}
                        <TopMenu id="app-mode-menu" label="App mode" open={menus.open === "app"} onOpenChange={menus.setMenu("app")}
                            trigger={
                                <button id="app-mode-toggle" title={appLabel} aria-controls="app-mode-menu"
                                    aria-label={`App mode: ${appLabel}. Change app mode`}>
                                    {APP_MODES.map(m => (
                                        <Icon key={m} className="top-control-icon" id={APP_MODE_INFO[m].iconId} size={16}
                                            style={m === appMode ? undefined : { display: "none" }}>{APP_MODE_INFO[m].icon}</Icon>
                                    ))}
                                </button>
                            }>
                            {APP_MODES.map(m => (
                                <TopMenuItem key={m} onSelect={() => onPickAppMode(m)}>
                                    <button className="app-mode-item" data-value={m} aria-current={m === appMode}>
                                        <Icon>{APP_MODE_INFO[m].icon}</Icon>
                                        <span>{APP_MODE_INFO[m].label}</span>
                                    </button>
                                </TopMenuItem>
                            ))}
                        </TopMenu>
                    </div>
                    {/* Mobile menu content */}
                    <span className="menu-list-label">Theme</span>
                    <div className="menu-pill-group" id="theme-segmented" role="group" aria-label="Theme">
                        {([["light", "Light", PILL_SUN], ["dark", "Dark", MOON]] as const).map(([value, label, icon]) => {
                            const active = (value === "dark") === dark;
                            return (
                                <button key={value} className={`pill-option${active ? " active" : ""}`} data-value={value}
                                    aria-pressed={active} onClick={() => setTheme(value === "dark")}>
                                    <Icon>{icon}</Icon>
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                    <div className="menu-divider" />
                    <span className="menu-list-label">Mode</span>
                    <div className="menu-pill-group menu-pill-vertical" id="app-mode-segmented" role="group" aria-label="App mode">
                        {APP_MODES.map(m => (
                            <button key={m} className={`pill-option${m === appMode ? " active" : ""}`} data-value={m}
                                aria-pressed={m === appMode} onClick={() => onPickAppMode(m)}>
                                <Icon>{APP_MODE_INFO[m].icon}</Icon>
                                {APP_MODE_INFO[m].label}
                            </button>
                        ))}
                    </div>
                    <div className="menu-divider" id="formats-divider" />
                    <span className="menu-list-label" id="formats-label">Formats</span>
                    <div id="formats-section" className="menu-pill-group menu-pill-vertical" role="group" aria-label="Format filter">
                        {FORMAT_MODES.map(m => (
                            <button key={m.value} className={`pill-option${m.value === format ? " active" : ""}`} data-value={m.value}
                                aria-pressed={m.value === format} onClick={() => pickFormat(m.value)}>{m.short}</button>
                        ))}
                    </div>
                    {/* Compression sits last: it is the longest list and set once. */}
                    <div className="menu-divider" id="quality-divider" />
                    <span className="menu-list-label" id="quality-label">{binding.title}</span>
                    <div className="menu-pill-group menu-pill-vertical" id="quality-segmented" role="group" aria-label="Compression">
                        {binding.choices.map(c => (
                            <button key={c.value} type="button" className={`pill-option${c.value === level ? " active" : ""}`} data-value={c.value}
                                aria-pressed={c.value === level} onClick={() => { if (c.value !== level) pickLevel(c.value); }}>{c.label}</button>
                        ))}
                    </div>
                </div>
            </div>
        </>
    );
}
