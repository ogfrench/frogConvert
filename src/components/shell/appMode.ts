import { createStore } from "../lib/createStore.ts";
import type { AppMode } from "../../router.ts";

/** Which workspace is on screen. Written by main.ts, read by the top bar. */
export const appModeStore = createStore<AppMode>("converter");

export const APP_MODES: readonly AppMode[] = ["converter", "pdf-editor", "compress"];
