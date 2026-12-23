import { resolve, relative } from "path";
import fs from "fs";
import { createHash } from "crypto";
import { defineConfig, runnerImport } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { VitePWA } from "vite-plugin-pwa";
import tsconfigPaths from "vite-tsconfig-paths";

import { execSync, spawn } from "child_process";

import { generateSeoPages } from "./src/seo/generate.ts";
import { notFoundHtml } from "./src/seo/NotFoundPage.tsx";

/**
 * Auto-spawn the API server (src/api/index.ts) as a child process on dev
 * startup. This lets the browser UI proxy to /api/* and reach Node-only
 * handlers (e.g. libreoffice, which shells out to soffice) without requiring
 * the developer to manage a second terminal.
 *
 * Skips spawning if port 3000 is already serving /health - useful when the
 * developer runs `bun run api` manually for debugging.
 */
function apiServerPlugin() {
  let apiProcess = null;
  return {
    name: 'api-server',
    apply: 'serve',  // dev mode only
    async configureServer(server) {
      // `apply: 'serve'` is not narrow enough: Vitest builds a Vite server in
      // serve mode, so every `vitest run` was silently spawning a full API
      // server on port 3000 plus the headless Chromium its bridge warms up.
      //
      // Nothing in the suite wants either. What it cost: a fixed port held for
      // the length of every run, so a second run - or a `bun run dev` in
      // another terminal - made the child die on EADDRINUSE with a bare "Fatal
      // error", which reads like a test failure and is not one; a Chromium
      // launched per run for nobody; and the "something prevents Vite server
      // from exiting" warning plus a 10s teardown stall that has been on the
      // end of every run for months. The API's own tests spawn what they need
      // on an ephemeral port (test/helpers/corpusAgents.ts).
      if (process.env.VITEST) return;

      // Probe existing API server first - skip spawn if already running.
      // Verify it's actually a frogConvert API (not some unrelated service
      // happening to answer /health with 200) by checking the body shape.
      try {
        const resp = await fetch('http://127.0.0.1:3000/health', {
          signal: AbortSignal.timeout(500)
        });
        if (resp.ok) {
          const body = await resp.json().catch(() => null);
          if (body && Array.isArray(body.handlers)) {
            console.log('[api-server] existing frogConvert /health responded; reusing instance on port 3000');
            return;
          }
          console.warn('[api-server] port 3000 answered /health but not with frogConvert marker; spawning our own on a fresh process');
        }
      } catch { /* nothing listening, spawn our own */ }

      apiProcess = spawn('bun', ['run', 'src/api/index.ts'], {
        stdio: ['ignore', 'inherit', 'inherit'],
        env: { ...process.env, PORT: '3000' },
        shell: process.platform === 'win32',  // Windows needs shell to resolve "bun"
      });

      apiProcess.on('error', (err) => {
        console.warn('[api-server] failed to spawn:', err.message);
      });

      const cleanup = () => {
        if (apiProcess && !apiProcess.killed) {
          apiProcess.kill();
          apiProcess = null;
        }
      };
      server.httpServer?.once('close', cleanup);
      process.once('exit', cleanup);
      process.once('SIGINT', () => { cleanup(); process.exit(0); });
      process.once('SIGTERM', () => { cleanup(); process.exit(0); });
    },
  };
}

const isDesktopBuild = process.env.IS_DESKTOP === 'true';
const CROSS_ORIGIN_ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/**
 * Emitted file names of the app shell: every entry chunk plus the transitive
 * closure of its *static* imports. Populated during generateBundle and read by
 * the precache manifestTransform below.
 *
 * Per page this is exactly the set Vite already emits `<link rel="modulepreload">`
 * tags for, so visiting that page costs no extra bandwidth. The precache is
 * origin-wide, though, so it also pulls the other entries' shells - notably the
 * ~1.6 MB docs entry, which statically imports mermaid and highlight.js. That
 * weight is the price of docs/index.html being precached at all; shrinking it
 * means making those two dynamic imports in src/docs/, not dropping the chunk
 * here, because HTML precached without its JS is the exact bug this fixes.
 *
 * What precaching buys is atomicity: the HTML and the JS it names land in the
 * same versioned precache and can never disagree. Dynamic imports (the ~250
 * lazy handler chunks) are deliberately excluded; they stay runtime-cached so a
 * cold install doesn't pull 17 MB.
 */
const shellChunks = new Set();

/**
 * `new URL("/assets/<file>", import.meta.url)` as Rollup leaves it in a rendered
 * chunk - Vite's form for a worker or any other asset addressed by URL rather
 * than imported. Deliberately narrow: it must not match `import("./x.js")`,
 * which is how the lazily loaded handler chunks appear.
 */
// The optional empty-string prefix is how Vite 8 emits it: ``+import.meta.url.
const WORKER_URL_RE = /new URL\(\s*["'`]\/(assets\/[A-Za-z0-9._-]+\.js)["'`]\s*,\s*(?:(?:``|""|'')\s*\+\s*)?import\.meta\.url\s*\)/g;

/** A relative static import in a built chunk; `import("./x.js")` does not match. */
const STATIC_IMPORT_RE = /(?:\bfrom|\bimport)\s*["'`]\.\/([A-Za-z0-9._-]+\.js)["'`]/g;

/**
 * Absolute build output directory, captured from the resolved config rather
 * than assumed to be ./dist, so every plugin here reads and writes the files
 * this build actually produced.
 *
 * Three of them used to hardcode ./dist - the precache assertion, seo-pages
 * and csp-hashes - which quietly made the output directory un-overridable. A
 * test building to a temp directory still got its SEO pages written into
 * ./dist, and two builds running concurrently (vitest runs test files in
 * parallel workers) fought over the same _headers file: whichever substituted
 * the CSP placeholder first made the other fail with "found 0".
 */
let resolvedOutDir = resolve(__dirname, 'dist');

function collectShellChunks() {
  return {
    name: 'collect-shell-chunks',
    apply: 'build',
    configResolved(config) {
      resolvedOutDir = resolve(config.root ?? __dirname, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      // Deliberately additive rather than reset-per-call: vite-plugin-pwa runs
      // a second, nested Vite build for the service worker itself, and clearing
      // here would empty the set before the manifestTransform reads it.
      const visit = (fileName) => {
        if (shellChunks.has(fileName)) return;
        const chunk = bundle[fileName];
        if (!chunk || chunk.type !== 'chunk') return;
        shellChunks.add(fileName);
        // `imports` is static imports only; `dynamicImports` is not walked.
        for (const imported of chunk.imports) visit(imported);
      };
      for (const chunk of Object.values(bundle)) {
        // Compress loads on demand, but a first visit to it offline must work.
        const workspace = /\/CompressWorkspace\.ts$/.test(chunk.facadeModuleId ?? '');
        if (chunk.type === 'chunk' && (chunk.isEntry || workspace)) visit(chunk.fileName);
      }
    },
  };
}

/**
 * Inline src/pwa/bootRecovery.js into the <head> of every HTML entry.
 *
 * Injected rather than imported because it must run when the app bundle did not
 * load, and shared across entries because the failure is origin-wide: docs and
 * headless precache their own shells and strand the same way. head-prepend puts
 * the listener in place before any module script can error.
 *
 * The csp-hashes plugin walks the built HTML and hashes every inline script, so
 * this is covered by the policy automatically.
 *
 * Gated off for desktop the same way VitePWA is. Electron serves from app://
 * with no service worker and no deploy that can move an asset out from under
 * it, so there is no stale shell to recover from - and the handler's purge and
 * reload would be a reload of a packaged app for no reason.
 */
// Renders the React-owned parts of index.html into it, in dev and in the build,
// so first paint does not wait for React. See src/components/prerender.tsx.
function prerenderPlugin() {
  return {
    name: 'prerender-components',
    transformIndexHtml: {
      order: 'pre',
      async handler(html) {
        if (!html.includes('<!--prerender:')) return html;
        const { module } = await runnerImport(resolve(__dirname, 'src/components/prerender.tsx'), {
          configFile: false,
          logLevel: 'error',
          // Styles are bundled by the real build; vite cannot process them here.
          plugins: [{ name: 'no-css', enforce: 'pre', resolveId: id => id.endsWith('.css') ? '\0no-css' : null, load: id => id === '\0no-css' ? '' : null }],
        });
        return html.replace(/<!--prerender:([\w-]+)-->/g, (_, name) => module.prerender(name));
      },
    },
  };
}

// public/404.html, rendered from src/seo/NotFoundPage.tsx instead of copied.
function notFoundPlugin() {
  return {
    name: 'not-found-page',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '404.html', source: notFoundHtml() });
    },
    configureServer(server) {
      server.middlewares.use('/404.html', (_req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(notFoundHtml());
      });
    },
  };
}

function bootRecoveryPlugin() {
  const source = fs.readFileSync(resolve(__dirname, 'src/pwa/bootRecovery.js'), 'utf8');
  return {
    name: 'boot-recovery',
    transformIndexHtml() {
      return [{ tag: 'script', children: source, injectTo: 'head-prepend' }];
    },
  };
}

const projectPkg = JSON.parse(fs.readFileSync("./package.json", "utf-8"));
// An explicit VITE_COMMIT_SHA wins over `git rev-parse`, because the one build
// that cannot ask git is the one that most needs an answer: .dockerignore keeps
// .git out of the image build context, so the rev-parse below throws there and
// every image ever built stamped itself 'dev'. That stamp is what main.ts
// invalidates the persisted format cache against, so a self-hosted user stayed
// pinned to their first visit's format list across image upgrades - the bug
// fixed for the web app in #35, still live on Docker. Passing the build-arg was
// not enough on its own: a `define` for import.meta.env.VITE_COMMIT_SHA
// overrides the value Vite derives from the environment, so the env var was
// read and then discarded. Normalised to the same short form rev-parse returns,
// since CI passes the full 40-character SHA and this string is rendered as the
// commit link in the docs footer.
const commitSha = (() => {
  const fromEnv = (process.env.VITE_COMMIT_SHA || '').trim();
  if (fromEnv) return /^[0-9a-f]{40}$/i.test(fromEnv) ? fromEnv.slice(0, 7) : fromEnv;
  try {
    return execSync('git rev-parse --short HEAD', { stdio: 'pipe', encoding: 'utf8' }).trim();
  } catch (e) {
    // Log the error for debugging purposes during development, but don't fail the build.
    console.warn("Could not determine git commit SHA. Defaulting to 'dev'. Error:", e.message);
    return 'dev';
  }
})();

export default defineConfig({
  appType: 'mpa',
  define: {
    'import.meta.env.VITE_APP_NAME': JSON.stringify(projectPkg.productName || "frogConvert"),
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(new Date().toISOString()),
    'import.meta.env.VITE_COMMIT_SHA': JSON.stringify(commitSha),
    'import.meta.env.VITE_IS_DESKTOP': JSON.stringify(isDesktopBuild),
    'import.meta.env.VITE_NAV_DOCS': (() => {
      const docs = [];
      const scanDir = (dir) => {
        if (!fs.existsSync(dir)) return;
        fs.readdirSync(dir).forEach(file => {
          if (file.endsWith('.md')) {
            const content = fs.readFileSync(resolve(dir, file), 'utf-8');
            // Support both YAML frontmatter (---) and HTML comment frontmatter (<!-- docs-frontmatter ... -->)
            const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/) ||
              content.match(/^<!--\s*docs-frontmatter\r?\n([\s\S]*?)\r?\n-->/);
            if (fmMatch) {
              const fm = {};
              fmMatch[1].split(/\r?\n/).forEach(line => {
                const [key, ...val] = line.split(':');
                if (key && val.length) fm[key.trim()] = val.join(':').trim();
              });
              if (fm.label) {
                docs.push({ 
                  file, 
                  icon: fm.icon || '📝', 
                  label: fm.label, 
                  desc: fm.desc || '' 
                });
              }
            }
          }
        });
      };
      
      scanDir(__dirname); // Root (README.md)
      scanDir(resolve(__dirname, 'docs'));
      
      // De-duplicate by filename (prioritize root version) and sort
      const uniqueDocs = [];
      const seen = new Set();
      // Put README first, then others alphabetically
      const sorted = docs.sort((a, b) => {
        const aIsReadme = a.file === 'README.md';
        const bIsReadme = b.file === 'README.md';
        if (aIsReadme && bIsReadme) return 0;
        if (aIsReadme) return -1;
        if (bIsReadme) return 1;
        return a.label.localeCompare(b.label);
      });
      
      sorted.forEach(d => {
        if (!seen.has(d.file)) {
          uniqueDocs.push(d);
          seen.add(d.file);
        }
      });

      return JSON.stringify(uniqueDocs);
    })(),
  },
  resolve: {
    // Force top-level copies; d3-sankey nests d3-array which nests internmap without exports field
    dedupe: ['internmap'],
  },
  build: {
    sourcemap: true,
    target: "esnext",
    // Vendor chunks (vexflow ~1.1 MB, font ~1.2 MB, docs/mermaid ~1.6 MB, three.js ~720 KB)
    // are already lazy-loaded as separate chunks; further splitting yields no user-visible
    // benefit. Raise the warning ceiling so legitimate vendor weight isn't reported as a
    // problem on every build.
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        docs: resolve(__dirname, "docs/index.html"),
        headless: resolve(__dirname, "headless/index.html"),
        // Self-contained deck, not part of the docs nav (the scanner only
        // picks up .md carrying a docs-frontmatter block). Declared here so
        // it is actually served: unbuilt, the only way to read it was to
        // open the file off disk, which is how it went a release without
        // anyone noticing it was unreachable.
        slidedeck: resolve(__dirname, "docs/slidedeck.html"),
      },
      // Desktop build skips vite-plugin-pwa (Electron runs from app:// where
      // a service worker is useless). Without the plugin, the `virtual:pwa-register`
      // module is unresolvable. Mark it external so Rollup leaves the dynamic
      // import as-is; the runtime guard in src/pwa/registerSW.ts ensures we
      // never actually execute it in a desktop bundle.
      ...(isDesktopBuild ? { external: ["virtual:pwa-register"] } : {}),
    },
  },
  worker: {
    format: "es",
  },
  test: {
    globals: true,
    environment: 'jsdom',
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      // Submodule tests - run by the submodule's own test suite, not ours
      'src/handlers/terraria-wld-parser/**',
      'src/handlers/gimper/**',
      // Agent worktrees (Claude Code) are whole checkouts of this repo.
      '.claude/**',
    ],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 20000,
    // WASM modules (7z-wasm, ImageMagick, etc.) accumulate memory in fork
    // workers that V8 cannot reclaim.  Recycle workers before they OOM.
    vmMemoryLimit: '1gb',
  },
  optimizeDeps: {
    exclude: [
      "@ffmpeg/ffmpeg",
      "@sqlite.org/sqlite-wasm",
      "@bokuweb/zstd-wasm",
      "d3-sankey"
    ],
    include: [
      "internmap"
    ]
  },
  base: "/",
  // Same cross-origin isolation as production (netlify.toml), so dev and
  // preview exercise the SharedArrayBuffer path users get.
  preview: { headers: CROSS_ORIGIN_ISOLATION },
  server: {
    headers: CROSS_ORIGIN_ISOLATION,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
        // changeOrigin rewrites Host but not Origin, so a POST from this page
        // reached the API as Origin localhost:5173 / Host 127.0.0.1:3000 and
        // src/api/localRequest.ts refused it. Speak for the page only when the
        // browser itself says the call is same-origin (pages cannot forge
        // Sec-Fetch-Site); anything else is forwarded as is and still refused.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            if (req.headers['sec-fetch-site'] === 'same-origin') {
              proxyReq.setHeader('origin', 'http://127.0.0.1:3000');
            }
          });
        },
      }
    }
  },
  plugins: [
    react(),
    tailwindcss(),
    prerenderPlugin(),
    notFoundPlugin(),
    collectShellChunks(),
    !isDesktopBuild && bootRecoveryPlugin(),
    {
      name: 'spa-fallback',
      configureServer(server) {
        // Returning a function runs this AFTER Vite's built-in static file serving,
        // so real files (JS, CSS, WASM, etc.) are still served normally.
        return () => {
          server.middlewares.use((req, res, next) => {
            const url = (req.url || '').split('?')[0];
            if (!url.includes('.') && !url.startsWith('/docs/') && !url.startsWith('/headless/')) {
              req.url = '/index.html';
            }
            next();
          });
        };
      }
    },
    apiServerPlugin(),
    {
      /**
       * Emits the static pages: one per doc, one per format hub, one per
       * conversion pair, plus per-mode copies of index.html and a generated
       * sitemap. See src/seo/generate.ts.
       *
       * writeBundle, NOT closeBundle. csp-hashes runs in closeBundle and walks
       * every .html in dist/ to compute the sha256 allowlist; writeBundle is
       * guaranteed to run first regardless of plugin order, so pages emitted
       * here are hashed rather than silently blocked. The generated pages are
       * script-free, but the per-mode index.html copies are not, and those are
       * exactly the ones that would break.
       */
      name: 'seo-pages',
      apply: 'build',
      async writeBundle() {
        // Desktop builds are packaged for Electron and have no crawler to
        // serve, so the pages are pure weight there.
        if (isDesktopBuild) return;
        const { warnings } = await generateSeoPages({
          root: __dirname,
          outDir: resolvedOutDir,
          strict: true,
          log: (msg) => console.log(msg),
        });
        for (const w of warnings) console.warn(`[seo] ${w}`);
      },
    },
    {
      /**
       * Write a sha256 for every inline <script> that ships into the CSP.
       *
       * The two inline blocks in index.html cannot simply become files: the
       * first applies `.dark` before the first paint, so an external script
       * adds a round trip and can reintroduce the white flash it exists to
       * prevent. Hashes keep them inline and still let the policy name them.
       * Nonces are the other option and need per-request server generation,
       * which a static host does not do.
       *
       * Hashes are computed from the FINAL files in dist/ rather than during
       * transformIndexHtml, because a hash that does not match the shipped
       * bytes is worse than no hash: it looks correct and blocks the script.
       */
      name: 'csp-hashes',
      apply: 'build',
      closeBundle() {
        const outDir = resolvedOutDir;
        const headers = resolve(outDir, '_headers');
        if (!fs.existsSync(headers)) return;

        const hashes = new Set();
        const walk = (dir) => {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = resolve(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.html')) collect(full);
          }
        };
        const collect = (file) => {
          const html = fs.readFileSync(file, 'utf8');
          const re = /<script([^>]*)>([\s\S]*?)<\/script>/g;
          let m;
          while ((m = re.exec(html))) {
            const attrs = m[1];
            // Only inline, executable scripts are hashable. A `src` script is
            // covered by 'self'; ld+json is data and is never executed.
            if (/\bsrc\s*=/.test(attrs)) continue;
            if (/type\s*=\s*["'](?!module|text\/javascript)/.test(attrs)) continue;
            const body = m[2];
            if (!body.trim()) continue;
            hashes.add(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
          }
        };
        walk(outDir);

        const list = [...hashes].join(' ');
        // Substitute on the policy line only. The comment block above it names
        // the placeholder too, and a plain string replace takes the *first*
        // occurrence - which silently rewrote the prose and left the real
        // header untouched, so every inline script was blocked while the build
        // log cheerfully reported success.
        let substituted = 0;
        const out = fs.readFileSync(headers, 'utf8').split('\n').map((line) => {
          if (line.trimStart().startsWith('#')) return line;
          if (!/Content-Security-Policy/.test(line)) return line;
          if (!line.includes('__CSP_SCRIPT_HASHES__')) return line;
          substituted++;
          return line.replace('__CSP_SCRIPT_HASHES__', list);
        }).join('\n');

        if (substituted !== 1) {
          this.error(`csp-hashes: expected exactly one policy line with the placeholder, found ${substituted}`);
          return;
        }
        fs.writeFileSync(headers, out);
        this.info(`csp-hashes: wrote ${hashes.size} inline-script hash(es)`);
      }
    },
    {
      name: 'markdown-server',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url.endsWith('.md')) {
            const urlPath = req.url.replace(/^\//, '').split('?')[0];
            
            // Map /docs/*.md requests to their file locations
            // If it's in /docs/, check if it's there or at project root
            let filePath;
            if (urlPath.startsWith('docs/')) {
              const filename = urlPath.slice('docs/'.length);
              const rootPath = resolve(__dirname, filename);
              const docsPath = resolve(__dirname, 'docs', filename);

              // Prioritize file at root (README.md, etc) if it exists, otherwise check docs/
              filePath = fs.existsSync(rootPath) ? rootPath : docsPath;

              // Path traversal protection: ensure the resolved file is within the project root.
              // Uses relative() rather than startsWith() to handle case-insensitive filesystems (Windows).
              const rel = relative(__dirname, filePath);
              if (rel.startsWith('..')) {
                next();
                return;
              }
            } else {
              filePath = resolve(__dirname, urlPath);
              const rel = relative(__dirname, filePath);
              if (rel.startsWith('..')) {
                next();
                return;
              }
            }

            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              res.setHeader('Content-Type', 'text/markdown');
              res.end(fs.readFileSync(filePath));
              return;
            }
          }
          next();
        });
      }
    },
    viteStaticCopy({
      targets: [
        {
          src: "node_modules/@flo-audio/reflo/reflo_bg.wasm",
          dest: "wasm"
        },
        {
          src: "node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.*",
          dest: "wasm"
        },
        {
          src: "node_modules/@imagemagick/magick-wasm/dist/x86/magick.wasm",
          dest: "wasm"
        },
        {
          src: "src/handlers/pandoc/pandoc.wasm",
          dest: "wasm"
        },
        // Ghostscript ships as a directory, not a single wasm: gs.mjs imports
        // ./browser.js and ./gs.js by relative path at runtime. Copying the set
        // verbatim (rather than bundling) keeps those relative imports working
        // and is the only loading path verified to initialise - see
        // scripts/ghostscript-smoke.mjs. LICENSE travels with it because
        // Ghostscript is AGPL-3.0.
        {
          src: "node_modules/@jspawn/ghostscript-wasm/gs.mjs",
          dest: "wasm/gs"
        },
        {
          src: "node_modules/@jspawn/ghostscript-wasm/gs.js",
          dest: "wasm/gs"
        },
        {
          src: "node_modules/@jspawn/ghostscript-wasm/browser.js",
          dest: "wasm/gs"
        },
        {
          src: "node_modules/@jspawn/ghostscript-wasm/gs.wasm",
          dest: "wasm/gs"
        },
        {
          src: "node_modules/@jspawn/ghostscript-wasm/LICENSE",
          dest: "wasm/gs"
        },
        {
          src: "src/handlers/libopenmpt/libopenmpt.wasm",
          dest: "wasm"
        },
        {
          src: "src/handlers/libopenmpt/libopenmpt.js",
          dest: "wasm"
        },
        {
          src: "node_modules/js-synthesizer/externals/libfluidsynth-2.4.6.js",
          dest: "wasm"
        },
        {
          src: "node_modules/js-synthesizer/dist/js-synthesizer.js",
          dest: "wasm"
        },
        {
          src: "src/handlers/midi/TimGM6mb.sf2",
          dest: "wasm"
        },
        {
          src: "src/handlers/espeakng.js/js/espeakng.worker.js",
          dest: "js"
        },
        {
          src: "src/handlers/espeakng.js/js/espeakng.worker.data",
          dest: "js"
        },
        // Auto-sync all documentation files. CLAUDE.md is gitignored local-only
        // instructions, so it must not be copied into a build someone can serve.
        { src: "!(CLAUDE).md", dest: "docs" },
        { src: "docs/*.md", dest: "docs" },
        { src: "LICENSE", dest: "docs" },
        { src: "LICENSE.upstream-GPLv2", dest: "docs" },
        { src: "COPYRIGHT", dest: "docs" },
        {
          src: "node_modules/pdf-parse/dist/pdf-parse/web/pdf.worker.mjs",
          dest: "js"
        },
        {
          src: "src/handlers/tarCompressed/liblzma.wasm",
          dest: "wasm"
        },
        {
          src: "node_modules/turbowarp-packager-browser/dist/scaffolding/*",
          dest: "js/turbowarp-scaffolding"
        },
        {
          src: "node_modules/7z-wasm/7zz.wasm",
          dest: "wasm"
        }
      ]
    }),
    // SW + manifest only for the web build. Desktop runs from app:// where
    // a service worker would be both useless and a registration footgun.
    !isDesktopBuild && VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      strategies: 'injectManifest',
      srcDir: 'src/pwa',
      filename: 'sw.ts',
      includeAssets: [
        'favicon.ico',
        'frog-emoji.webp',
        'social-preview.png',
        'robots.txt',
        'apple-touch-icon-180.png'
      ],
      manifest: {
        name: 'frogConvert - convert files privately in your browser',
        short_name: 'frogConvert',
        description: 'Convert 70+ file formats, compress images, audio, video and PDFs, and edit PDFs, all in your browser. Nothing is uploaded.',
        start_url: '/',
        scope: '/',
        id: '/',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        theme_color: '#0a0a0a',
        background_color: '#0a0a0a',
        orientation: 'any',
        lang: 'en',
        dir: 'ltr',
        categories: ['productivity', 'utilities'],
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/apple-touch-icon-180.png', sizes: '180x180', type: 'image/png' }
        ],
        screenshots: [
          { src: '/pwa-screenshot-narrow.png', sizes: '640x1136', type: 'image/png', form_factor: 'narrow' },
          { src: '/pwa-screenshot-wide.png', sizes: '1920x1080', type: 'image/png', form_factor: 'wide' }
        ],
        // OS integration: "Open with frogConvert" + share-target. Mirror the converter's
        // input formats; entry handler in src/main.ts reads launchQueue / share POST.
        file_handlers: [
          {
            action: '/',
            accept: {
              'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tiff', '.heic', '.heif', '.svg', '.avif'],
              'video/*': ['.mp4', '.mov', '.webm', '.mkv', '.avi'],
              'audio/*': ['.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.midi', '.mid'],
              'application/pdf': ['.pdf'],
              'text/*': ['.txt', '.md', '.csv', '.json', '.xml', '.yaml', '.yml', '.html'],
              'application/zip': ['.zip'],
              'application/x-7z-compressed': ['.7z']
            }
          }
        ],
        share_target: {
          action: '/?share-target=1',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [{ name: 'file', accept: ['*/*'] }]
          }
        },
        launch_handler: { client_mode: 'navigate-existing' }
      },
      injectManifest: {
        // Precache the entry HTMLs, CSS, registry, icons, fonts AND the app
        // shell JS (entry chunks + their static-import closure, filtered by the
        // manifestTransform below). The ~250 lazy handler chunks stay out and
        // are runtime-cached in src/pwa/sw.ts, so a cold install still doesn't
        // pre-pull 17 MB.
        //
        // The JS *must* be precached with the HTML that names it. Precaching
        // index.html alone pinned returning users to asset hashes from the
        // build they first visited; after a deploy those URLs are gone from the
        // server, the SPA fallback answered 200 text/html for them, and the app
        // rendered fully but bound no JavaScript - a dead UI that only clearing
        // site data could fix. Precache is versioned and atomic, so shipping
        // both halves through it is what keeps them in step.
        globPatterns: [
          '*.{html,ico,webp,png,svg,json,txt,woff2}',
          '**/index.html',
          'assets/*.css',
          'assets/*.js',
          // The hashed Inter subsets. The CSS that @font-faces them is
          // precached, so leaving them out breaks the same invariant one more
          // level down: after a deploy the precached CSS names seven font URLs
          // the deploy has deleted and the app renders in a fallback face, and
          // offline it does the same on a cold paint. ~213 KiB for all seven;
          // the browser still only downloads the subsets a page's unicode-range
          // actually needs, this only decides what install puts on disk.
          'assets/*.woff2'
        ],
        manifestTransforms: [
          (entries) => {
            /*
             * Workers are structural, not lazy. `new Worker(new URL('/assets/
             * x.js', import.meta.url))` bakes a hashed URL into a chunk exactly
             * the way a <script src> bakes one into HTML, so precaching the
             * chunk without the worker recreates the original bug one level
             * down: after a deploy the shell loads from the precache, names the
             * previous build's worker, and that URL is gone. Two are reachable
             * this way and neither is optional - route-search is built during
             * graph init on every page load, conversion for every conversion.
             *
             * Read off disk rather than from `chunk.code` in generateBundle:
             * there the reference is still an unresolved Rollup placeholder, so
             * matching it there silently finds nothing.
             *
             * Only this form is followed. A lazy import emits `import("./x.js")`
             * plus a __vite__mapDeps table, and those ~250 handler chunks must
             * stay out of the precache.
             *
             * `entries` is what workbox actually globbed off disk, and it is the
             * only safe thing to read: shellChunks comes from the bundle graph,
             * which still lists chunks Vite went on to inline into their HTML -
             * assets/slidedeck-*.js is one - and those never exist as files.
             */
            const emitted = new Set(entries.map((entry) => entry.url));
            const shell = new Set(shellChunks);
            // A worker is its own build, so shellChunks never sees what it
            // imports; those are followed from the files on disk.
            const workerFiles = new Set();
            for (const url of shell) {
              if (!url.endsWith('.js') || !emitted.has(url)) continue;
              const code = fs.readFileSync(resolve(resolvedOutDir, url), 'utf8');
              // Iterating a Set observes additions made during iteration, so a
              // worker that itself names a worker is picked up too.
              for (const [, ref] of code.matchAll(WORKER_URL_RE)) {
                workerFiles.add(ref);
                shell.add(ref);
              }
              if (!workerFiles.has(url)) continue;
              for (const [, dep] of code.matchAll(STATIC_IMPORT_RE)) {
                workerFiles.add(`assets/${dep}`);
                shell.add(`assets/${dep}`);
              }
            }

            /*
             * The service-worker registration module, which is what shows the
             * "New version available" prompt. It reaches the bundle as a
             * dynamic import - it has to, because `virtual:pwa-register` does
             * not exist in a desktop build and Rollup would fail to resolve a
             * static one - so the closure above cannot see it.
             *
             * Left out, it 404s for exactly the user it exists to serve: after
             * a deploy the shell loads from the precache, this module does not,
             * registerSW never runs, and the update prompt that would have
             * moved that user onto the new build never appears. They stay on
             * the old shell until some unrelated lazy chunk happens to fail and
             * trip the recovery path instead. It is ~1 KiB.
             */
            const REGISTER_RE = /^assets\/virtual_pwa-register-[^/]+\.js$/;
            const register = entries.filter((entry) => REGISTER_RE.test(entry.url));
            if (register.length !== 1) {
              throw new Error(
                `[pwa] expected exactly one virtual_pwa-register chunk, found ${register.length}. ` +
                `vite-plugin-pwa has renamed it, and the update prompt is about to stop ` +
                `surviving deploys - silently, because nothing else references this file.`
              );
            }
            for (const entry of register) shell.add(entry.url);

            const manifest = entries.filter((entry) => (
              !entry.url.endsWith('.js') || shell.has(entry.url)
            ));
            const kept = manifest.filter((entry) => entry.url.endsWith('.js')).length;
            const dropped = entries.length - manifest.length;

            /*
             * Assert the invariant this whole arrangement exists to hold: every
             * script a precached HTML file names must itself be precached.
             *
             * Checked against the built HTML rather than against shellChunks so
             * it stays true regardless of how the closure was computed - a chunk
             * silently dropped for exceeding maximumFileSizeToCacheInBytes would
             * reintroduce exactly the skew this prevents, and would otherwise
             * only show up as a dead UI for returning users after a deploy.
             */
            const precached = new Set(manifest.map((entry) => entry.url));
            const missing = [];
            for (const entry of manifest) {
              if (entry.url.endsWith('.html')) {
                const html = fs.readFileSync(resolve(resolvedOutDir, entry.url), 'utf8');
                for (const [, url] of html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)) {
                  if (!precached.has(url)) missing.push(`${url} (referenced by ${entry.url})`);
                }
              } else if (entry.url.endsWith('.css')) {
                // Precached CSS must not name a font the precache lacks.
                const css = fs.readFileSync(resolve(resolvedOutDir, entry.url), 'utf8');
                for (const [, url] of css.matchAll(/url\(\s*["']?\/(assets\/[^")']+\.woff2)/g)) {
                  if (!precached.has(url)) missing.push(`${url} (font of ${entry.url})`);
                }
              } else if (entry.url.endsWith('.js')) {
                // The same invariant one level down: a precached chunk must not
                // name a worker the precache does not carry. Checked against the
                // emitted bytes rather than against the closure that produced
                // them, so a change in how Rollup renders these URLs fails the
                // build instead of silently precaching a shell with a hole in it.
                const code = fs.readFileSync(resolve(resolvedOutDir, entry.url), 'utf8');
                for (const [, url] of code.matchAll(WORKER_URL_RE)) {
                  if (!precached.has(url)) missing.push(`${url} (worker of ${entry.url})`);
                }
              }
            }
            if (missing.length > 0) {
              throw new Error(
                `[pwa] ${missing.length} script(s) referenced by precached HTML are not ` +
                `themselves precached, which strands returning users after a deploy:\n  ` +
                missing.join('\n  ')
              );
            }

            console.log(
              `[pwa] precaching ${kept} shell chunk(s); ` +
              `${dropped} lazy chunk(s) left to the runtime cache`
            );
            return { manifest, warnings: [] };
          }
        ],
        globIgnores: [
          '**/wasm/**',
          // The browser Office engine (~78 MB) is downloaded only on request
          // and kept in its own cache (src/core/officeEngine).
          '**/office-engine/**',
          '**/js/turbowarp-scaffolding/**',
          '**/*.sf2',
          '**/docs/*.md',
          // Format-handler precache. main.ts fetches it dynamically and
          // caches it in localStorage; precaching here would pin users to
          // stale handler signatures across deploys until they manually
          // clear site data.
          'cache.json'
        ],
        maximumFileSizeToCacheInBytes: 2 * 1024 * 1024
      },
      devOptions: { enabled: false }
    }),
    tsconfigPaths()
  ]
});
