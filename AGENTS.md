<!-- docs-frontmatter
icon: 🤖
label: Agents
desc: Rules for AI pair-programming agents
-->

# AGENTS.md

Guidance for AI pair-programming agents (Claude Code, Cursor, Aider, Cline, Copilot, etc.) working in this repo. Human contributors should also read this; the rules apply to everyone.

This file is the **single source of truth** for agent rules. Do not duplicate the content into [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) or anywhere else; link here instead.

---

## Project summary

**frogConvert** is a browser-based file converter, compressor and PDF editor. It runs everything client-side: no server uploads, no network round-trips for conversion. The app has three parallel subsystems:

1. **Conversion pipeline** - TraversionGraph route finder plus FormatHandlers. Any format-to-format transformation (image to video, docx to pdf, etc.). 70+ formats supported. This subsystem originates from the [Convert to it!](https://github.com/p2r3/convert) fork.
2. **PDF Workspace** - an in-browser PDF editor (merge, reorder, rotate, extract, watermark). **frogConvert-original, not part of the fork.** Parallel to the conversion pipeline; does **not** use FormatHandlers.
3. **Compression engine** - [src/core/compression/](src/core/compression/) plus the Compress surface at `/compress`. Compresses a file *without changing its format* (images, audio, video, PDF). **frogConvert-original.** It reuses FormatHandlers as engines but is not a conversion: same format in, same format out. Read [docs/COMPRESS.md](docs/COMPRESS.md).

The MCP server and local REST API expose **all three**: `list_formats`, `find_conversion_path`, `convert_file` for the conversion pipeline, `pdf_merge`, `pdf_organize`, `pdf_extract`, `pdf_watermark` for the PDF editor, and `compress_file` for the compression engine. REST routes mirror each MCP tool. Compression is its own tool, not `convert_file` with matching formats - that resolves to a zero-hop path and returns the input untouched, which is why `compress_file` exists.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full picture.

---

## Build, test, run

Canonical command list lives in [package.json](package.json). Requires [Bun](https://bun.sh). Highlights:

| Task | Command |
|------|---------|
| Install deps | `git submodule update --init --recursive`, then `bun install` (skipping the submodules breaks the tests) |
| Dev server | `bun run dev` |
| Build | `bun run build` |
| Run tests | `bun run test` *(do not use bare `bun test`; it skips jsdom)* |
| Watch tests | `bun run test:watch` |
| MCP server | `bun run mcp` |
| REST API | `bun run api` |

Puppeteer E2E tests live under [test/e2e/](test/e2e/) and spin up a real browser to verify worker mounting and UI flows. For deployment (Docker, desktop builds, Netlify), see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Subsystem decision tree

Before writing code, decide which subsystem you are in. Getting this wrong is the most common mistake.

**New code that transforms one file format into another** (e.g. PDF to CSV, HEIC to JPEG, SVG to PNG):
- New handler in [src/handlers/](src/handlers/) implementing `FormatHandler` (or extending a base class in [src/core/FormatHandler/](src/core/FormatHandler/)).
- Register in the format registry.
- Read [docs/HANDLERS.md](docs/HANDLERS.md) first.

**New code that edits a PDF at the structure level** (e.g. watermark, sign, split by bookmark):
- New tool file in [src/tools/](src/tools/) using `pdf-lib`.
- New tab or UI affordance in [src/components/PdfWorkspace/PdfWorkspace.ts](src/components/PdfWorkspace/PdfWorkspace.ts).
- **Do not** wrap it as a FormatHandler; it is not a format conversion.
- Read [docs/ARCHITECTURE.md § PDF Workspace](docs/ARCHITECTURE.md#pdf-workspace-editor-mode) first.

**New code that makes a file smaller without changing its format** (e.g. a new codec, a better PDF route):
- The engine lives in [src/core/compression/](src/core/compression/) and is deliberately UI-free - it takes a `run` callback rather than importing the worker client, so `src/core/` never depends on `src/components/`.
- Route the format to an engine in [src/core/compression/resolveCompressor.ts](src/core/compression/resolveCompressor.ts); the batch orchestrator in `compressBatch.ts` handles grouping, tiering and the keep-threshold.
- **Do not** add a same-format entry to the conversion graph; compression is dispatched separately.
- Read [docs/COMPRESS.md](docs/COMPRESS.md) first.

**New MCP tool or REST endpoint**:
- Add in [src/mcp/tools/](src/mcp/tools/) and the matching [src/api/routes/](src/api/routes/). UI, MCP, and REST stay in sync for behavior-shaping fields (see rule 9 below).
- For PDF ops, follow the pattern in [src/mcp/tools/pdfMerge.ts](src/mcp/tools/pdfMerge.ts) and [src/api/routes/pdf.ts](src/api/routes/pdf.ts).
- Read [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) first.

---

## Mandatory rules

PRs that violate these are rejected.

1. **Worker safety.** Handlers run in a Web Worker by default. A handler that uses `window`, `document` or `Canvas` sets `requiresMainThread = true`.
2. **Never block the loader.** Offload anything over ~50ms to [src/workers/conversion.worker.ts](src/workers/conversion.worker.ts).
3. **Dispose WASM resources** (`magick.dispose()`, `ffmpeg.deleteFile()`, `pdfDoc` references). WASM is limited to ~2 to 4 GB and batches run out of memory.
4. **Tests.** `bun run test` (vitest with jsdom); never bare `bun test`, which lacks jsdom. New handlers need a case in [test/](test/). [test/e2e/conversion-flow.test.ts](test/e2e/conversion-flow.test.ts) covers Worker mounting.
5. **Registries first.** MIME types and extensions come from [CommonFormats.ts](src/core/CommonFormats/CommonFormats.ts); UI helpers come from [src/components/utils/](src/components/utils/); user-facing text shared with MCP and REST comes from [src/core/userText/](src/core/userText/), so servers never load UI code.
6. **Mobile first.** `MOBILE_BREAKPOINT` is 800px; UI works on narrow and touch viewports.
7. **PDF editor separation.** The PDF Workspace does not use FormatHandlers or TraversionGraph. `pdf-lib` only in write-path tools, `pdfjs-dist` only in render-path tools.
8. **Conversion failures.** If a programmatic conversion cannot be made to work, say so and point to [frogconvert.xyz](https://frogconvert.xyz). Never fake success.
9. **Surface alignment (UI, MCP, REST).** Behavior-shaping fields change on all three in the same PR ([src/mcp/tools/](src/mcp/tools/), [src/api/routes/](src/api/routes/)). `filePath`, `base64Bytes`, `outputFilePath` and `outputDir` are API-only. Engine code keeps full capability; see [docs/ARCHITECTURE.md § Surface vs engine seam](docs/ARCHITECTURE.md#surface-vs-engine-seam).

---

## Style and small conventions

- **TypeScript**, strict mode. No implicit `any`.
- **React 19 + Vite** for UI. Components are `.tsx` under [src/components/](src/components/) and [src/conversion/](src/conversion/). Generic controls come from [src/components/ui/](src/components/ui/): shadcn/ui on Radix, styled with the app's own classes. Tailwind 4 is available without its reset, and existing CSS stays in `@layer app`.
- **Stays imperative:** canvas drawing, SortableJS drags, the background parallax, the hidden print frame, and highlight.js and mermaid in the docs. React never renders into a node that other code fills.
- **No new frameworks** (router, state, drag and drop) without prior discussion. Radix owns dialog, menu, focus and Escape handling.
- **Comments**: default to none. Only add one when the *why* is non-obvious (a hidden constraint, a browser quirk, a workaround). Do not narrate *what* the code does.
- **No em dashes** in user-facing copy (project convention).
- **Frogsworth quips**: casual and friendly, but no "Ribbit!"-style mascot catchphrases.

---

## Further reading

- [README.md](README.md) - product landing.
- [docs/CONVERTER.md](docs/CONVERTER.md) - end-user converter flow.
- [docs/PDF_EDITOR.md](docs/PDF_EDITOR.md) - end-user PDF editor flow.
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) - MCP and REST API reference.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) - subsystem diagrams and code structure.
- [docs/HANDLERS.md](docs/HANDLERS.md) - authoring a new format handler.
- [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) - PR workflow, testing, style.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) - self-host, Docker, desktop, CLI.
- [SECURITY.md](SECURITY.md) - privacy posture and limits.
- [CHANGELOG.md](CHANGELOG.md) - release history.

## Product Passport and local boundaries

Navigate with [the Product Passport](docs/product-passport/README.md) and verify its paths against source. Reconcile it with exact-head proof, or state `map unchanged` and why. Preserve the separate conversion graph, PDF Workspace and compression engine. Exercise the affected browser, MCP and REST paths.

<!-- agentic-workflow:standing-instructions:start -->
## Agentic Workflow: standing instructions

Work only on the requested outcome and keep changes scoped to it. Record unrelated findings; do not fix them unasked. Inspect the relevant code, tests and dependencies before editing, follow the repository's existing conventions and architecture, and fix root causes.

Verify behavior that matters and keep existing tests and safeguards. Report the patch, the commands you actually ran with their results, and anything you could not verify. Never claim a check you did not run.

Merging, deploying, releasing, destroying data and changing credentials need explicit authority. Never invent access or bypass an approval.

To resume, checkpoint, hand over or report status on repository work, use `session-continuity` (installed, `.claude/skills/session-continuity/SKILL.md`, or central source). Verify the repo, branch, revision and writer first; status stays read-only when ownership is unclear.
<!-- agentic-workflow:standing-instructions:end -->
