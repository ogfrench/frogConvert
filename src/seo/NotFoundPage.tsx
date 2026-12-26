// The 404 page. Rendered to a static file by the build, so it loads no React.
import { renderToStaticMarkup } from "react-dom/server";
import { Wordmark } from "../components/Wordmark.tsx";
import { CSS, THEME_SCRIPT } from "./notFoundAssets.ts";

function NotFoundPage() {
  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta httpEquiv="X-Content-Type-Options" content="nosniff" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="icon" href="/favicon.ico" type="image/x-icon" />
        <title>Page not found | frogConvert</title>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body>
        <header className="page-header">
          <a href="/" className="logo" aria-label="frogConvert home">
            <Wordmark />
          </a>
        </header>
        <main className="error-page">
          <p className="error-code" aria-label="Error 404">404</p>
          <h1 className="error-title">Page not found</h1>
          <p className="error-body">The address you entered does not exist.</p>
          <a href="/" className="btn-home"><span aria-hidden="true">←</span> Back to frogConvert</a>
        </main>
      </body>
    </html>
  );
}

export const notFoundHtml = (): string => `<!DOCTYPE html>\n${renderToStaticMarkup(<NotFoundPage />)}\n`;
