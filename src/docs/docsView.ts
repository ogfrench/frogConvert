import { createStore } from '../components/lib/createStore.ts';
import type { BuildInfo } from './build-info.ts';

export interface NavDoc { file: string; icon: string; label: string; desc: string }
export interface TocEntry { id: string; text: string; depth3: boolean }

/** The page as the build renders it, before the script has read what this build is. */
export const docsBuild = createStore<{ docs: NavDoc[]; info: BuildInfo }>(
  { docs: [], info: { appName: 'frogConvert', time: '...', sha: '...' } });

/** The document on screen. `run` counts navigations, so each one starts from a fresh element. */
export type DocView = { file: string; run: number } & (
  | { state: 'loading' }
  | { state: 'ready'; html: string }
  | { state: 'failed'; reason: string }
);
export const docView = createStore<DocView>({ file: '', run: 0, state: 'loading' });

export const sidebarOpen = createStore(false);

export const toc = createStore<{ entries: TocEntry[]; active: string }>({ entries: [], active: '' });
