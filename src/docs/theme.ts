import hljsLightUrl from 'highlight.js/styles/github.min.css?url';
import hljsDarkUrl from 'highlight.js/styles/github-dark.min.css?url';
import { themeStore } from '../components/TopBar/theme.ts';

function stylesheet(id: string, href: string): HTMLLinkElement {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.id = id;
  link.href = href;
  document.head.append(link);
  return link;
}

/** Keeps the code highlighting, and whatever else `onChange` redraws, on the page's theme. */
export function followTheme(onChange: () => void): void {
  const light = stylesheet('hljs-light', hljsLightUrl);
  const dark = stylesheet('hljs-dark', hljsDarkUrl);
  const apply = () => {
    light.disabled = themeStore.get();
    dark.disabled = !themeStore.get();
  };
  apply();
  themeStore.subscribe(() => { apply(); onChange(); });
}
