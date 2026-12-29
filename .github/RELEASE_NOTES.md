<!--
Body for the GitHub Release, passed to softprops/action-gh-release as
`body_path` in .github/workflows/electron.yml.

It exists because the release body is otherwise whatever
`generate_release_notes` produces, so recutting a tag silently replaced
hand-written notes with a bare "What's Changed" list. Keep this file in step
with the version being tagged; the generated PR list is appended below it
automatically, so do not paste one here.
-->

## What's new in 3.6.4

Security and reliability maintenance for local conversion integrations. No new conversion features.

---

## What's new in 3.6.3

Security and accessibility maintenance; no new conversion features.

- **Accessibility:** the "or tap to browse" hint on the upload box is easier to read in light mode, with at least 4.5:1 contrast.
- **Security:** `semver` is raised to 5.7.3, 6.3.2 and 7.8.6 (GHSA-rfgr-cjwv-66j6), and `hono` to 4.13.28 (GHSA-fchq-xxfc-3c5m, low severity).
- **Dependencies:** 16 packages are updated, including DOMPurify 3.5.2 and the MCP SDK 1.32.3. ImageMagick stays at 0.0.45, because newer builds write invalid Aseprite files.
- **Docs:** instructions for `bunx frogconvert` are replaced, because the npm package is not published.

No claim is made that the dependency tree is vulnerability-free.

---

## What's new in 3.6.2

- **Colors:** light and dark themes now use the standard shadcn zinc palette. In dark mode the background is near-black instead of pure black, and cards sit one shade above it.

---

## What's new in 3.6.1

- **WebP in Safari and other WebKit browsers:** converting to WebP no longer saves a PNG named `.webp`.
- **PDF editor:** Delete, Escape and undo keys no longer act on it while another screen is shown.
- **Compress:** tapping a file type tab no longer opens the file picker.
- **Tool switch:** the small arrow next to the tool name is gone.
- **Offline:** Compress works on a first visit, and says so when an engine has not been downloaded yet.
- **Phones and accessibility:** the menu closes after picking a tool, narrow screens show Organize pages clear of their buttons, and screen readers hear added files.
- **Docs:** links inside the in-app documentation open the right page.

---

## What's new in 3.6.0

- **Rebuilt interface:** the whole app is now built with React and shadcn/ui. It is meant to look and work as before; conversion engines are unchanged. The first load is somewhat larger and slower.
- **Easier tool switching:** on desktop, the switch between Converter, PDF Editor and Compress now names the tool you are in.
- **Fixes:** compression works offline after one online use, cleared files are released from memory, the watermark preview is no longer stretched, `/convert` redirects correctly behind a Docker port mapping, and several keyboard and screen-reader problems are fixed.
- **Requires** Safari 16.4, Chrome 111 or Firefox 128, or newer.

---

## What's new in 3.5.14

- **Security:** Bun 1.5.0 aligns CI, builds and native plugin compilation with the upstream security fixes. Update the installed native frogConvert plugins when this release is available.
- **Smaller Organize output:** reordering, rotating or deleting pages no longer stores shared fonts and images once per page. A 30-page test file went from 2.08 MB to 77 KB.
- **REST API:** `/compress` no longer fails on filenames outside Latin-1, and `/convert` no longer fails when extra output files have such names. A JSON body that is not an object now gets a 400.
- Organizing a page that does not exist now names the page and the file.

---

## What's new in 3.5.13

Desktop security update. Electron 45.8.2 includes the Node.js 24.24.0 security fixes. Update the installed desktop app to get the patched runtime. No new conversion features or changes to the browser or Bun-based conversion paths.

---

## What's new in 3.5.12

Dependency and CI maintenance; no new conversion features.

- **Dependencies:** Electron 45.6.1, DOMPurify 3.5.1, marked 18.4.0, fflate 0.8.4 and zstd-wasm 0.0.28. The web build now uses Vite 8 and the tests Vitest 5.
- **CI:** superseded PR runs are cancelled, and verified workflow sync PRs skip the app jobs.

No claim is made that the dependency tree is vulnerability-free or that real-host acceptance has been completed.

---

## What's new in 3.5.11

Security and dependency maintenance; no new conversion features.

- **Security:** protobufjs is pinned to 8.8.0, fixing GHSA-vr58-973w-rrxh, GHSA-85hq-9rm8-3w8q and GHSA-v773-3wx6-qc35. It is reached through ts-flp.
- **Dependencies:** marked 18.3.0, vexflow 5.11.0, three-mesh-bvh 0.10.0, three-bvh-csg 0.0.19, Electron 45.5.0, puppeteer and puppeteer-core 25.19.0.
- **CI:** native plugin preview artifacts expire after one day, and failed conversion tests keep browser diagnostics.

No claim is made that the dependency tree is vulnerability-free or that real-host acceptance has been completed.

---

## What's new in 3.5.10

- Update `cross-spawn` and the Hono Node adapter in the MCP SDK dependency tree.
- Update Mermaid and KaTeX for documentation diagrams and strengthen verification of generated source map findings in the artifact scan.
- Update desktop packaging and web build dependencies, pin workflow actions to commit SHAs, and raise the CI audit gate to high severity.
- One moderate advisory remains in a legacy `glob` copy used by Electron packaging. Its dependency chain still uses the callback API from glob 7.

---

## What's new in 3.5.9

Security and release verification maintenance; no new conversion features.

- **Security:** Resolve `cross-spawn` to 7.1.0 for GHSA-ghv9-86vm-4v8m, a critical Windows batch-file command injection advisory.
- **Release verification:** The published-package installation smoke workflow now covers macOS Intel as well as Apple silicon and Windows for the applicable packages; native release acceptance remains separate from source CI.

No claim is made that the dependency tree is vulnerability-free or that real-host acceptance has been completed.

---

## What's new in 3.5.8

Dependency and runtime maintenance: a security update to the HTML sanitizer, and Electron 45 for the desktop app.

- **Security:** DOMPurify is 3.5.0. It fixes several sanitizer bypasses in template expressions and in-place sanitizing. Documentation pages are sanitized as strings with the default configuration, which the 3.5.0 behavior changes do not affect.
- **Desktop:** Electron is 45.4.1, up from 44.9.3. The desktop build passes, and an unpacked Linux build launched under a virtual display. Windows and macOS packaging is first exercised by this release build, and real desktop acceptance is separate.
- **Dependencies:** puppeteer and puppeteer-core 25.18.1, marked 18.2.1, vexflow 5.9.0, pe-library 2.0.3, papaparse 5.7.1 and @types/bun 1.4.5.

**Remaining limits:** no claim is made that the dependency tree is free of moderate or low advisories.

---

## What's new in 3.5.7

Dependency security maintenance, with no new conversion features.

- **Security:** the high-severity dependency advisories from the November audit are resolved. `bun audit` reports 17 findings (14 moderate, 3 low) down from 131 (56 high).
- **Build:** `mermaid` is pinned to 11.14.0 and `@mermaid-js/parser` to 1.1.0 so the generated-artifact secret scan stays clean. The credential exposure checks on build output are stricter.
- **Dependencies:** `buffer` is now a declared dependency. Dependabot leaves `pdfjs-dist` and `@imagemagick/magick-wasm` 0.0.46 alone.
- **Tests:** the Frogsworth quip tests no longer fail on an unlucky random pick.

**Remaining limits:** the 17 moderate and low findings are not claimed fixed, and no claim of vulnerability-free dependencies is made. CI is green for this commit. Windows and macOS desktop packaging for the changed dependencies is first exercised by this release build, and real desktop and host acceptance remains separate.

---

## What's new in 3.5.5

A small footer-navigation and release-documentation patch. The conversion engine and MCP runtime are unchanged.

- **Cross-link:** frogConvert now links to frogQuiz from its existing footer, styled like the neighboring docs link (#156).
- **Navigation:** the external frogQuiz link opens in a new tab with `noopener noreferrer`, while internal docs navigation stays in the same tab (#157).
- **Documentation:** README and AI plugin guidance now direct readers to the latest GitHub release, preserving the v3.5.4 distinctions between portable Claude workspace skills and native local MCP executables (#156).

Claude workspace import, local-host ChatGPT support, and real-client MCP execution are not established by a published ZIP or passing CI. Installers and native plugin packages require the release workflow's own verification.

---

## What's new in 3.5.4

A Claude workspace-upload packaging fix, without changes to the conversion engine.

- **New:** `frogconvert-claude-workspace-v3.5.4.zip` contains a root Claude plugin manifest and four portable skills, with no bundled executable or unusable local MCP configuration. It can guide workflows but cannot itself convert files.
- **Unchanged native capability:** Windows, macOS Intel/Apple Silicon and Linux Claude Code and ChatGPT binary ZIPs are still built and checksum-verified as separate local-host candidates.
- **Cheaper CI:** packaging PRs run fast Python archive checks; full native platform probes remain available manually and still run for publication in the release workflow.

Actual Claude workspace upload must still be tested in the UI. ChatGPT desktop local-MCP permission, local security, and full host acceptance remain open. Do not mistake a valid ZIP or MCP smoke test for an approved installation.

---

## What's new in 3.5.3

A compatibility and dependency maintenance release after v3.5.2. No new hosted conversion service or additional local file privileges.

- TypeScript 7.0.2 with narrow source compatibility fixes for legacy handler types and DOM APIs (#117).
- Routine Bun dependency refresh, keeping ImageMagick WASM at 0.0.45 because 0.0.46 failed the Aseprite converter regression (#150).
- GitHub Actions updates and synced Claude development guidance (#136, #148).

Main-branch CI is green. Desktop platform installers, actual Claude/ChatGPT host execution and the separate PDF.js viewer scripting advisory remain distinct release/acceptance obligations. This release does not claim to fix or verify them.

---

## What's new in 3.5.2

Security patches for the TOON decoder and the PDF fallback path, a repaired audit command, and the footer and CI fixes shipped since 3.5.1.

- The `.toon` decoder now uses `@toon-format/toon` 2.3.1, with a regression test for prototype-like keys.
- When Ghostscript is unavailable, PDF canvas rendering no longer evaluates scripts (`isEvalSupported: false`).
- The Bun audit script runs as `bun audit --audit-level=high`.
- The FPE credit in the footer is 9px and baseline-aligned.

Not changed by this release: the separate PDF.js viewer scripting advisory, the live Content-Security-Policy headers, and real-host installation of the Claude and ChatGPT plugins. Those remain open items.

---

## What's new in 3.5.1

The existing native Claude/ChatGPT packaging safety fixes now ship with frogConvert's established 512px application icon, matched listing/composer branding, consistent plugin metadata and a canonical compatibility manifest. No additional file privileges or hosted conversion service are introduced.

The release workflow now builds native Claude and ChatGPT plugin ZIPs on Linux x64, Windows x64 and macOS (ARM64/x64), checks archive digests, and attaches the platform-specific candidates alongside desktop installers. Native MCP smoke tests do not establish that ChatGPT Desktop accepts local executors; install and host approval remain independent.

---

## What's new in 3.5.0

**Version-aligned 3.5 baseline for native AI plugin candidates.**

The local-first AI plugin packages now have native MCP smoke and packaging checks on Linux x64, Windows x64, macOS Intel and macOS Apple Silicon. The archive builder includes the project's GPL license, upstream GPLv2 license and copyright notices; regression checks cover both source plugin versions and the shipped notices.

The **ChatGPT desktop package remains an engineering candidate, not a supported installation or public download**. OpenAI approval is still required for local MCP execution, and clean-host installation, full native/WASM conversion coverage, and remaining filesystem race and Windows reparse-point risks still require acceptance. This release does not change the main browser converter's processing architecture or expose an upload service.

Previous release: [v3.4.11](https://github.com/ogfrench/frogConvert/releases/tag/v3.4.11). Full history in [CHANGELOG.md](https://github.com/ogfrench/frogConvert/blob/master/CHANGELOG.md).

---

## About frogConvert

frogConvert is a universal file converter, compressor and PDF editor that runs entirely in your browser. Convert between 70+ formats, compress images, audio, video and PDFs, or edit PDFs, all without a single byte leaving your machine, and drive the same engine from AI agents and scripts through the MCP server or the local REST API.

### Convert anything to anything
- 70+ file formats across images, audio, video, documents and more.
- A routing engine (shortest path over the format graph) chains conversions automatically, so it can get from A to B even when there is no direct converter, picking the best route for you.

### Compress without losing what matters
- A dedicated Compress mode for images, audio, video and PDFs, with per-file savings shown before you download.
- Real PDF compression via Ghostscript-WASM: text stays text, not rasterized into an image.
- Never worse: a re-encode that saves less than 2% is discarded and you keep the original.

### Built-in PDF editor
- Merge, reorder, extract pages, and watermark PDFs, all in the same tool.

### Private by design
- Everything runs client-side in the browser. Files are never uploaded to a server, so nothing is stored, logged, or sent anywhere.

### For agents and scripts
- MCP server: clone the repo and run `bun run mcp`, exposing conversion, compression and PDF editing as tools to AI agents.
- Local REST API: `bun run api`, the same engine behind a simple HTTP interface for scripts and automation.

### Run it your way
- Use it in the browser, self-host it, run it in Docker, or build it as a desktop app.

### Built on
- TypeScript, Vite, and a Vitest + Puppeteer test suite.
- Ghostscript, ImageMagick, FFmpeg, Pandoc, pdf-lib and pdf.js do the heavy lifting; the full list is in the README.
- A fork of "Convert to it!" by p2r3, whose conversion pipeline frogConvert inherits and builds on. **Compress and the PDF editor are frogConvert originals**, neither exists upstream, as are the MCP server, the REST API and the test suite.

### No warranty
frogConvert is provided as is, with no warranty and no security audit. See [SECURITY.md](https://github.com/ogfrench/frogConvert/blob/master/SECURITY.md).

