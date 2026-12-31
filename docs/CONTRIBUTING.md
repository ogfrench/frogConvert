<!-- docs-frontmatter
icon: ⚙️
label: Contributing
desc: PR workflow, testing, style
-->

# Contributing to frogConvert

For developers extending or fixing frogConvert. Audience is humans; AI agents should read [../AGENTS.md](../AGENTS.md) instead (same rules, distilled).

This document covers **process**: how to structure PRs, test, and match the project's style.

For **authoring a new format handler**, see [HANDLERS.md](HANDLERS.md). For **system design**, see [ARCHITECTURE.md](ARCHITECTURE.md). For **MCP and REST**, see [INTEGRATIONS.md](INTEGRATIONS.md).

---

## Reporting bugs, giving feedback, and contributing

Found a bug, want a new format added, have feedback on the converter or PDF editor, or want to contribute? Email **francois.prevot@frog.co**. For a bug or feedback, include:

- The input file format (and output format, for conversion bugs).
- The browser and OS you're on.
- A short description of what you expected vs. what happened.
- If possible, a sample file that reproduces the issue (do not send anything sensitive, frogConvert is fully client-side, but email isn't).

For a contribution, say what you would like to change before you start, so it fits the three subsystems and the rules in [../AGENTS.md](../AGENTS.md); the PR workflow is in section 6 below. Same address for security reports. See [../SECURITY.md](../SECURITY.md).

---

## 1. Directory structure

The codebase is a TypeScript Vite project with a React UI. Full responsibilities are in [ARCHITECTURE.md § Code Structure at a Glance](ARCHITECTURE.md#code-structure-at-a-glance). Day-to-day, these are the directories you will touch most:

- [src/handlers/](../src/handlers/) - one file per conversion tool (FFmpeg, ImageMagick, Pandoc, etc.). New format support lives here.
- [src/core/](../src/core/) - `FormatHandler` interface, base classes, `CommonFormats` registry, `TraversionGraph`, quality planners, and [src/core/compression/](../src/core/compression/) (the UI-free compression engine).
- [src/components/](../src/components/) - UI (React and TypeScript), including `store/store.ts` for state, `PdfWorkspace/` for the PDF editor and `CompressWorkspace/` for the Compress surface.
- [src/tools/](../src/tools/) - PDF editor primitives (`pdfMerge.ts`, `pdfOrganize.ts`, `pdfExtract.ts`, `pdfWatermark.ts`, `pdfThumbnails.ts`).
- [src/mcp/](../src/mcp/) and [src/api/](../src/api/) - MCP server and REST API. Must stay in sync per [../AGENTS.md](../AGENTS.md).
- [src/workers/](../src/workers/) - `conversion.worker.ts` and `route-search.worker.ts`. Most heavy work runs here, not on the main thread.

**Three parallel subsystems.** Before adding code, know which one you are touching:

- **Conversion pipeline** routes through TraversionGraph and FormatHandlers. Any format-to-format transformation lives here. This is the piece that originates from the [Convert to it!](https://github.com/p2r3/convert) fork; see the Credits section of [../README.md](../README.md).
- **PDF Workspace** (editor mode) is a separate, **frogConvert-original** subsystem in [../src/components/PdfWorkspace/](../src/components/PdfWorkspace/) plus tool files in [../src/tools/](../src/tools/). **Not part of the fork.** The handler authoring guide in [HANDLERS.md](HANDLERS.md) does not apply here. See [ARCHITECTURE.md § PDF Workspace](ARCHITECTURE.md#pdf-workspace-editor-mode).
- **Compression engine** ([../src/core/compression/](../src/core/compression/) + [../src/components/CompressWorkspace/](../src/components/CompressWorkspace/)) makes a file smaller *without changing its format*. **frogConvert-original.** It borrows FormatHandlers as engines but does not use the conversion graph - dispatch happens in `resolveCompressor.ts`. The engine half is deliberately UI-free: it takes a `run` callback instead of importing the worker client, so `src/core/` never imports `src/components/`. Keep it that way. See [COMPRESS.md](COMPRESS.md).

---

## 2. UI and state management principles

The UI is React 19. Engines, handlers, tools and workers are plain TypeScript and never import React.

### How React is mounted
[App](../src/components/shell/App.tsx) is the whole page. The build renders it into `index.html` ([prerender.tsx](../src/components/prerender.tsx)), so first paint does not wait for JavaScript, and `main.ts` hydrates it with `mountApp()`. The first render must therefore not depend on browser-only data: a value read from storage goes into a store with a separate `prerendered` value.

Dialogs and the toast have a root of their own, so any code can open one. The docs page is [DocsApp](../src/docs/DocsApp.tsx), prerendered and hydrated the same way. The generated landing pages and the 404 page ([NotFoundPage.tsx](../src/seo/NotFoundPage.tsx)) are rendered to static HTML and load no React.

- A workspace whose code loads later fills its place through a store: Compress through a [slot](../src/components/lib/slot.ts), the PDF editor through [pdfShell](../src/components/PdfWorkspace/pdfShell.ts).
- An element that other code draws in (a canvas) is rendered childless and reached through a `ref`.
- SortableJS moves DOM nodes itself, so a drop handler puts the node back first and then updates state.

### State
Shared values live in `src/components/store/store.ts`. Those a React view must follow are observable boxes, read with [useStore](../src/components/lib/useStore.ts); the rest are plain `{ value }` objects whose writer repaints. Both are read and written through `.value`.

The PDF editor keeps its files, pages, selection, history and watermark settings in [pdfSession.ts](../src/components/PdfWorkspace/pdfSession.ts) as plain data. `PdfWorkspace.ts` calls `repaint()` after changing it.

Do not read state back from the DOM. If a view and other code need the same value, it belongs in a store.

### Controls
Use the primitives in [src/components/ui/](../src/components/ui/): `Button`, `Input`, `Tabs`, `DropdownMenu`, `Dialog`. They are shadcn/ui components on Radix, styled with the app's classes and tokens. `Button` with `variant="plain"` takes its look from its own class or container. The PDF editor's sliders, color picker, page cards and phone tray are its own.

### Popups and dialogs
- **[Dialog/dialogs.tsx](../src/components/Dialog/dialogs.tsx)** keeps the stack of open dialogs and renders each on Radix Dialog, which supplies the focus trap, Escape, outside clicks and hiding the page from screen readers. `openDialog(id, { view, ... })` takes a React element; `closeDialog(id)` returns focus to what opened it. `persistent` and `onEscape` decide what Escape and a tap outside do.
- **[Popup/Popup.tsx](../src/components/Popup/Popup.tsx)** is the one-at-a-time message dialog on top of it: `showPopup(<View/>)`, `hidePopup()`, `showAlertPopup()` and specialised helpers. A closed dialog is unmounted, so `#popup` exists only while it is open.
- **Phone menu.** [PhoneMenu](../src/components/TopBar/PhoneMenu.tsx) is a Radix dialog too, open from its own state.
- **Spinners.** Active conversions use the gooey spinner (`loader-gooey`); short blocking operations like cancellation use `loader-spinner`.
- **Stopping and partial downloads.** `isCancelled` and related state machine live in `src/conversion/cancellation.ts`. If a batch is stopped, `showPartialDownloadPopup()` offers a download of finished files. User-facing copy says **stop / stopping / stopped** everywhere - the button, the interstitial, the finished state and the per-file row labels. The internal identifiers still say `cancel` (`isCancelled`, `reason: "cancelled"`); only the strings changed. Don't reintroduce "Cancel" in visible copy - it reads as *dismiss this dialog*, which is the opposite of abandoning work in flight.
- **Scroll locking.** [setScrollLock(holder, locked)](../src/components/lib/scrollLock.ts) keeps the set of open surfaces that hold the page still and toggles `.scroll-lock` on `<html>`. Release it in the effect cleanup that took it.
- **Browser HTML-to-PDF export.** `src/conversion/htmlPdfExport.tsx` intercepts only single-file HTML/HTM → PDF in the web UI. It prepares a sandboxed print frame with `preparePrintPage()` before the user presses the final print button, so `print()` runs directly in the click callback. `printableDocument()` uses `{ blockNetwork: true }` to inject a strict no-network CSP *before* the browser print frame parses any relative assets. Shared desktop and MCP/REST printing must not acquire that restriction. On closing or switching to the explicit image fallback, dispose of the frame. Do not route Office, Markdown, image, batch, Electron, or MCP/REST conversions through this popup; and never report that browser printing saved a file, because the app cannot observe that outcome.

---

### Knip workspace export audit

The `@runtimewired` tag in `knip.jsonc` excludes individual exports that Knip cannot trace through the lazy module handles in `src/main.ts`. Keep the tag only while the corresponding runtime caller exists. The review of the 3.4.4 advisory classified all eleven findings:

| Finding | Decision and evidence |
|---|---|
| Compress `backToFiles` | Internal only; retained without export for the workspace button. |
| Compress `ingestExternalFiles` | Retained and tagged; share-target files arrive through `getCompressWorkspace()`. |
| PDF `getActiveTool` | Removed; Frogsworth reads the open tab from `pdfShell`. |
| PDF `ingestExternalFiles` | Retained and tagged; share-target files arrive through `getPdfWorkspace()`. |
| PDF `selectPdfTool` | Removed; no caller or dynamic wiring uses it, and tab handlers switch tools directly. |
| PDF `initPdfWorkspace` | Retained and tagged; `main.ts` initializes the lazy workspace on entry. |
| PDF `cleanup` | Retained and tagged; `main.ts` invokes it on mode exit. |
| PDF `resetAll` | Internal only; the UI and `__testing` still call it. |
| `MOBILE_BREAKPOINT` | Retained and used by the category media query, matching the 800px CSS breakpoint. |
| `MAX_PPTX_BATCH_XML_BYTES` | Internal only; the batch planner still uses it as its default. |
| `PptxBatchRange` | Internal only; the batch plan and its callbacks still use the type. |

Exports and types remain advisory in CI; this audit does not change the enforced categories.

---

## 3. Format mode system (Core / Core+ / All)

The format picker exposes three tiers that filter which output formats are visible. Configured in `src/components/store/store.ts`:

- **Core** - common everyday formats. A format must be in the `CORE_FORMATS` whitelist **and** its category must not be in `CORE_HIDDEN_CATEGORIES` (hidden: `data`, `font`, `code`, `other`).
- **Core+** (`plus` in code) - adds data, font, and extra media formats. Uses `PLUS_FORMATS` (superset of `CORE_FORMATS`) and `PLUS_HIDDEN_CATEGORIES` (hidden: `code`, `other`).
- **All** - every registered format; no filtering.

The mode only filters browsing. Format search covers every format and tags each match Core, Core+ or All (see `FormatModal.ts`).

If your new handler's formats do not appear in Core or Core+, add the format's short identifier (e.g. `"png"`, `"csv"`) to the relevant `Set` in `store.ts`. The selected mode persists in `localStorage`.

---

## 4. Cache system

frogConvert uses a pre-computed format cache (`public/cache.json`) to skip calling every handler's `init()` at startup. Without it, first page load is slow because each WASM handler must load to reveal its supported formats.

### How it works
1. **Build time.** `bun run cache:build` launches Puppeteer, loads the built site, waits for handlers to initialize, then calls `window.printSupportedFormatCache()` to serialize the handler→formats mapping.
2. **Runtime.** The app loads `cache.json` and builds the `TraversionGraph` immediately, no `init()` calls.
3. **On demand.** When a conversion is actually requested, only the handlers in the chosen path call `init()`.

### When to regenerate

- After adding, removing, or renaming a handler.
- After changing a handler's `supportedFormats`.

**Use `bun run cache:refresh`, not `cache:build`.** The two write to different
places and only one of them lasts:

| Script | Writes to | Survives? |
|---|---|---|
| `cache:refresh` | `public/cache.json` | **Yes** - this is the tracked file that ships |
| `cache:build` | `dist/cache.json` | No - `dist/` is gitignored, and the next build overwrites it with the copy from `public/` |

`cache:build` exists for `desktop:build`, which packages `dist/` directly and
never reads `public/`. Reaching for it to refresh the shipped cache is a no-op
that looks like it worked, which is how the committed cache silently fell three
handlers behind: through the whole v3 cycle it carried no `Ghostscript`,
`PdfCanvasCompress` or `imageToPdf` entries at all.

Both need a production build first, since they drive the built site:

```bash
bun run build && bun run cache:refresh
```

**Regeneration always enumerates the live handlers.** `scripts/buildCache.js`
serves the built site without any `cache.json`, so every handler runs `init()`
and an older cache in `dist/` cannot hide a change. Handler registration order
is fixed, so the output order is stable. It is part of the route cost
(`HANDLER_PRIORITY_COST` in
[TraversionGraph.ts](../src/core/TraversionGraph/TraversionGraph.ts)), so read
the diff before committing it.

**CI checks the committed cache.** It runs `bun run cache:build`, then
`bun run cache:verify`
([scripts/compareFormatCaches.mjs](../scripts/compareFormatCaches.mjs)), which
compares `public/cache.json` with the fresh `dist/cache.json` for handlers,
handler order and format metadata. A mismatch fails the build; fix it with
`bun run build && bun run cache:refresh` and commit the result.

In dev, the cache is optional; the app falls back to initializing all handlers at startup with a loading screen.

---

## 5. Testing

### Commands

- **`bun run test`** runs unit and integration tests (Vitest + jsdom). **Do not use bare `bun test`**; that invokes Bun's native runner which lacks jsdom.
- **`bun run test:watch`** runs tests in watch mode.
- **E2E** tests live in `test/e2e/` (Puppeteer) and verify that workers mount and the UI flow works. `bun run test:parity` opts in to browser UI parity; `bun run test:engine` opts in to the browser Office-engine suite. See each test’s build and fixture prerequisites.
- **`bun run test:shell`** runs the stale-shell recovery E2E, which is opt-in - see [The stale-shell suite](#the-stale-shell-suite-opt-in) below.
- **`bun run test:matrix`** runs everyday conversions (pdf→pptx, xlsx→csv/json/pdf, pptx/docx→pdf, png→jpg) through the real Converter on the built site and checks what comes out: slide counts, cell values, and whether the result says it is made of pictures. Opt-in and needs `bun run build` first; CI runs it in the build job. [test/e2e/convert-matrix.test.ts](../test/e2e/convert-matrix.test.ts).
- **`bun run test` leaves `dist/` holding a *desktop* build.** `test/e2e/electron-app.test.ts` sets `IS_DESKTOP=true` and builds into `dist/`, because that is where Electron's main process loads the app from. A desktop build has no service worker, no `sw.js` and no inlined boot handler, all gated off deliberately - so serving `dist/` after a test run and finding the PWA missing means the build is stale, not broken. Re-run `bun run build` first.

### The corpus suites (opt-in, and the ones that find real bugs)

Six suites in `test/e2e/` run real files through the real thing. Four drive the **built** app in a real browser - `corpus-compress`, `corpus-convert`, `corpus-pdf`, `corpus-combined` - and two drive the agent surfaces over their real transports: `corpus-api` (HTTP against a spawned `src/api/index.ts`) and `corpus-mcp` (stdio against `src/mcp/index.ts`). They exist because every serious defect in v3 lived in a seam between mocked units and was invisible to a green unit run - an encrypted PDF emptied and reported as an 83% saving, a truncated PDF returned as a blank page called a 99% win, a `.webm` not recognised as input at all.

They need ~49 MB of other people's files, so they are opt-in and skip loudly (`test/helpers/corpus.ts` prints a manifest of exactly what did not run and why - the inverse of `optionalDeps.ts`, which throws, because CI genuinely does have those dependencies and genuinely does not have this corpus):

```bash
bun run scripts/fetch-corpus.ts      # ~31 files from public repos
bun run scripts/make-adversarial.ts  # 12 generated edge cases
bun run build                        # they drive dist/, not the dev server
bun run test:corpus                  # sets FROG_CORPUS=1 for you
```

Deliberately **not** part of the default CI run: it needs a production build, a browser, and ~49 MB of downloads. `bun run test` skips all six suites, and says so. (The two agent suites need no build - they spawn the servers directly - but they share the same corpus gate.)

Shared plumbing lives in **two** helpers, split by what they drive. Add to the right one rather than starting a third copy.

`test/helpers/corpusBrowser.ts` - static server, browser, downloads, and re-opening PDF output with pdf-lib and pdfjs. Two things it encodes that cost a debugging round each: `.mjs` must be in the server's MIME map (Ghostscript ships `gs.mjs`, and a module script with the wrong type is refused, which looks exactly like a compression failure), and every suite waits for the handler registry rather than a fixed delay.

`test/helpers/corpusAgents.ts` - spawning the API and MCP servers, and the byte-level assertions both agent suites share. It encodes three constraints of its own:

- **`PORT=0`, always.** The API defaults to 3000 and vitest runs test files in parallel workers, so a fixed port fails as an unexplained connection refusal *inside a child process* rather than as the port conflict it is. The assigned port is read back off the line the server prints, because that is the only place it exists.
- **SIGTERM, never SIGKILL.** `browserBridge.ts` installs a SIGTERM handler whose exit path kills the Chromium it warmed up. SIGKILL leaks a browser per run.
- **Compare by size, page count and extracted text - not by bytes.** Ghostscript stamps an XMP `ModifyDate`, so the same file compressed twice a second apart already differs. A first version of the REST-vs-MCP parity test asserted byte equality and reported the app broken for it.

The two agent suites also check the surfaces against *each other*: both are thin wrappers over `compressForAgents`, and each was previously only ever compared against itself, so one drifting to different options would have gone unnoticed.

### The stale-shell suite (opt-in)

`test/e2e/stale-shell-recovery.test.ts` builds the app twice - a second deploy
derived from the first, with different asset hashes - serves both, and drives
Chromium across them to confirm a returning user on a stale shell recovers
instead of landing on a dead UI. It is the empirical counterpart to the
regression fixed in 3.0.0.

```bash
bun run test:shell                   # sets FROG_E2E_SHELL=1 for you
```

Opt-in for the same reason the corpus suites are, plus one of its own: it runs a
full production build and a browser (~62s) inside a worker parallel with every
other test file, and on a two-core CI runner that contention was enough to push
the MCP integration suite past the SDK's 60-second request timeout.

**What is not gated is the invariant itself.** Every script named by a precached
HTML file must itself be precached, and that is asserted at *build* time by the
`manifestTransforms` hook in `vite.config.js` - so `bun run build` fails in CI
whether or not this suite runs. What `test:shell` adds is the browser-level
confirmation.

It also shares the `optionalDeps.ts` gate, so it skips where `xlsx` or the
`image-to-txt` submodule are missing: it runs a real production build, and that
build cannot resolve them. As of 2026-08-29 both halves are satisfied on a
restricted network - the submodule moved off `git.sr.ht` onto the author's
GitHub mirror, and `xlsx` moved off `cdn.sheetjs.com` onto the `@e965/xlsx`
republish on npm - so `bun run test:shell` now runs anywhere `bun install`
does. It had never run outside CI before that, which is how a service worker
that could not install reached a release. The skip message names whichever
dependency is actually absent.

### Writing a handler test

Handler tests are **colocated** with the handler under `src/handlers/` (e.g. `src/handlers/myHandler.test.ts`). `test/` is reserved for e2e, fixtures, and shared mocks. Minimal:

```ts
import { expect, test } from 'vitest';
import CommonFormats from '../core/CommonFormats/CommonFormats.ts';
import myHandler from './myHandler.ts';

const encoder = new TextEncoder();

test('myHandler converts X to Y', async () => {
  const handler = new myHandler();
  await handler.init();

  const inputFormat = CommonFormats.PNG.supported('png', true, true, true);
  const outputFormat = CommonFormats.JPEG.supported('jpeg', true, true);

  const [output] = await handler.doConvert(
    [{ name: 'test.png', bytes: encoder.encode('...') }],
    inputFormat,
    outputFormat,
  );

  expect(output.name).toBe('test.jpeg');
});
```

### Test infrastructure

- **`test/setup.ts`** - Vitest preload. Mocks `navigator.deviceMemory` and provides `MockWorker` that routes messages through the route-search worker handler (jsdom has no real Web Worker support).
- **`test/MockedHandler.ts`** - stub `FormatHandler` for graph/pathfinding tests.
- **`test/resources/`** - fixture files.

---

## 6. PR workflow

1. **Fork and branch.** One topic per branch. Branch names are descriptive (`add-webp-handler`, `fix-safari-pdf-fallback`).
2. **Commit style.** Imperative, specific. Don't bundle unrelated changes.
3. **Run locally.** `bun run test` must be green. Run `bun run build` once before opening the PR.
4. **Docs.** If you change a handler, update `public/cache.json` via `bun run build && bun run cache:refresh` (see [Cache system](#4-cache-system) for why `cache:build` is the wrong one). If you change user-visible behaviour, touch the relevant doc ([CONVERTER.md](CONVERTER.md), [PDF_EDITOR.md](PDF_EDITOR.md), [INTEGRATIONS.md](INTEGRATIONS.md)) and add a [CHANGELOG.md](../CHANGELOG.md) bullet.
5. **Declare what you import.** A package that happens to be installed as somebody else's transitive dependency will import fine on your machine and keep working until that somebody bumps a version and drops it. If you `import` it, it belongs in `package.json`, and both `package.json` and `bun.lock` go in the commit - CI runs `bun i --frozen-lockfile` and fails if they disagree.
6. **Dead-code check.** `bun x knip --include files,dependencies,devDependencies,unlisted,binaries,unresolved,duplicates,enumMembers` is **enforced in CI** (see `.github/workflows/ci.yml`): a file nothing imports, an unused or undeclared dependency, or a duplicate export fails the build. Run the full `bun x knip` too - unused exports and types are advisory but real. If it flags a file that *is* used, the reference is probably invisible to it (a path inside a string, say), and the fix is to declare it in `knip.jsonc` as an entry rather than to ignore the finding. Read the warning at the top of that file before removing any ignore.

### Releasing

A release is a version bump merged to master; nothing else is needed.

1. In the PR, set `version` in `package.json`, add a `## [x.y.z]` section to [CHANGELOG.md](../CHANGELOG.md), and replace the `## What's new in x.y.z` section of `.github/RELEASE_NOTES.md`.
2. Merge. When master CI is green, its `release` job sees a version with no tag and dispatches `electron.yml` with `tag=vx.y.z`.
3. `electron.yml` checks that the tag matches `package.json`, that both notes files cover the version, and that CI passed on that exact commit, then builds Windows, macOS and Linux, and publishes the release only once all three installers are attached.

A verified canonical managed Markdown sync can reuse the preceding full master CI result only when the exact merge, source blobs and successful application jobs are proven. This does not authorize Docker or desktop publication. If full proof on that master commit is needed, rerun **all** jobs of its CI run; subsequent attempts run the full application checks. Manual release recovery still requires matching version, notes, tag and actual full CI proof; published release assets are immutable. Bun is pinned (`BUN_VERSION` in both workflows) and actions are pinned by commit, so a release builds with what CI tested.

---

## 7. Agent workflow

The full rules for AI pair-programming agents (Claude Code, Cursor, Aider, Cline, etc.) live in [../AGENTS.md](../AGENTS.md). That file is the single source of truth for agent behavior; this document covers the human contributor side only. The rules there apply equally to human contributors.

---

## See also

- [ARCHITECTURE.md](ARCHITECTURE.md) - internal design and subsystem boundaries.
- [HANDLERS.md](HANDLERS.md) - authoring a new format handler.
- [../AGENTS.md](../AGENTS.md) - rules for AI agents and contributors.
- [INTEGRATIONS.md](INTEGRATIONS.md) - MCP and REST API reference.
