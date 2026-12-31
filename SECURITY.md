<!-- docs-frontmatter
icon: 🔒
label: Security
desc: What this thing does and doesn't do
-->

# Security and privacy

## What this is, and what it is not

frogConvert is maintained in spare time, and it is provided
**as is**. There is no warranty of any kind - not of merchantability, not of
fitness for a particular purpose, and not of security. Sections 15 to 17 of the
[GPLv3](LICENSE) are the operative terms; this paragraph is the plain-English
version, not a replacement for them.

Concretely, that means:

- **No guarantee your files survive.** Conversion engines are complex third-party software. Keep your originals. The browser produces new downloads, and the packaged native plugins refuse existing output paths. The full local MCP/REST runtime can overwrite output paths unless configured otherwise.
- **No security guarantees or independent assurance.** Source reviews, security tests and dependency checks are not a certification or independent penetration test. The privacy properties below describe the intended design, not an absolute guarantee.
- **No SLA, no bug bounty, no commitment to fix anything.** Reports are welcome
  and taken seriously; see below. Nothing is promised about when, or whether, a
  given issue is addressed.
- **Not for anything where being wrong is expensive.** If you are handling
  regulated, legally sensitive or safety-critical documents, use software that
  carries an assurance someone will stand behind.

Anyone is free to use, study, modify and redistribute it under the GPLv3. The
absence of a warranty is part of what makes that possible.


## What happens to your files

On frogconvert.xyz, file conversion, compression and PDF editing run in the browser using JavaScript, WebAssembly and browser APIs. The site serves the application and engine assets; it does not offer a hosted conversion backend.

A few specifics:

- Desktop and local MCP/REST runtimes can use installed native engines or local headless Chromium. In local development, the browser can detect a same-origin `/api` route for LibreOffice; the hosted site explicitly disables that route. A self-hosted copy is only as private as its actual configuration.
- The application includes no analytics, telemetry, crash reporters or usage beacons. The web host necessarily receives requests for application and engine assets; this page does not claim a particular host logging or retention policy.
- `bun run mcp` talks over stdio (no network port). `bun run api` binds to `127.0.0.1:3000` by default (port configurable) and checks Host, Origin and Fetch Metadata. These checks are not user authentication. The conversion runs on the machine hosting the server; any paths, contents or responses shared with an AI client may be processed by that client or its model provider.
- Inter is bundled via `@fontsource-variable/inter`. If it doesn't load for some reason, the browser falls back to system fonts. No requests go to Google Fonts or any other font CDN.
- The PWA service worker caches files in your browser. You can clear it from the browser's site-data UI or via the in-app cache controls.
- Files dropped into the Converter, the PDF Editor **or Compress** get saved to IndexedDB so the Resume prompt can offer them back. Compress stores the chosen level alongside them. They auto-purge after 7 days; clearing site data wipes them right away.

## Limits worth knowing

- Safari struggles with some PDFs. See [docs/CONVERTER.md § Known limitations](docs/CONVERTER.md#known-limitations).
- Password-protected PDFs aren't supported. Strip the password first with another tool.
- When the REST API or MCP runs next to a production build, some conversions fall back to a Puppeteer-launched headless Chromium locally. Still your machine, but a real browser process spawns. See [INTEGRATIONS.md § Browser-Assisted Conversions](docs/INTEGRATIONS.md#browser-assisted-conversions---automatic-fallback).
- The notes above describe this repo and frogconvert.xyz. A fork, mirror, or self-hosted copy is its own thing and could have been modified.
- The REST API and MCP read and write local paths using the process permissions. Set `FROGCONVERT_SANDBOX_ROOT` to an existing directory to restrict those paths (including existing symlink escapes), and `FROGCONVERT_DENY_OVERWRITE=1` to reject overwrites. These checks are defense in depth, not OS isolation; concurrent parent-directory changes remain a race. `MAX_UPLOAD_MB` limits combined input bytes per request (default 4096 MiB); regular-file and bounded-read checks apply to path inputs. See [Deployment](docs/DEPLOYMENT.md#environment-variables).
- Dependencies are resolved by `bun.lock`. CI runs `bun audit --audit-level=high`; this is not continuous vulnerability monitoring or assurance that every dependency is safe.

Issues and PRs welcome on [GitHub](https://github.com/ogfrench/frogConvert).

## See also

- [docs/CONVERTER.md](docs/CONVERTER.md) and [docs/PDF_EDITOR.md](docs/PDF_EDITOR.md): the user-facing flows.
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md): MCP and REST.
- [CHANGELOG.md](CHANGELOG.md): release history.
