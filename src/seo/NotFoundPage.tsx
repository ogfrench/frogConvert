// The 404 page. Rendered to a static file by the build, so it loads no React.
import { renderToStaticMarkup } from "react-dom/server";
import { CSS, HOP_SCRIPT, THEME_SCRIPT } from "./notFoundAssets.ts";

const EMOJIS: { emoji: string; top: string; left?: string; right?: string; size: string; enter: string; float: string }[] = [
  { emoji: "🖼️", top: "12%", left: "5%", size: "2.8rem", enter: "0.125s", float: "0s" },
  { emoji: "📝", top: "25%", right: "15%", size: "3.5rem", enter: "0.25s", float: "-5s" },
  { emoji: "🎵", top: "68%", left: "10%", size: "3.5rem", enter: "0.375s", float: "-10s" },
  { emoji: "🎥", top: "55%", right: "8%", size: "4rem", enter: "0.5s", float: "-3s" },
  { emoji: "📖", top: "80%", right: "20%", size: "3rem", enter: "0.625s", float: "-8s" },
  { emoji: "📊", top: "35%", left: "18%", size: "3.5rem", enter: "0.75s", float: "-13s" },
  { emoji: "🎨", top: "10%", left: "40%", size: "3.5rem", enter: "0.875s", float: "-17s" },
  { emoji: "💻", top: "85%", left: "45%", size: "3.5rem", enter: "1.8s", float: "-20s" },
  { emoji: "📦", top: "5%", right: "35%", size: "3rem", enter: "1.125s", float: "-7s" },
];

const Frog = () => <img src="/frog-emoji.webp" alt="" className="frog-emoji-img" />;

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
        <div id="bg-visuals" aria-hidden="true">
          {EMOJIS.map(({ emoji, size, enter, float, ...place }) => (
            <div key={emoji} className="bg-pop" style={{ ...place, animationDelay: enter }}>
              <span style={{ fontSize: size, animationDelay: float }}>{emoji}</span>
            </div>
          ))}
        </div>
        <header className="page-header">
          <a href="/" className="logo" aria-label="frogConvert home">
            <span className="logo-emoji" aria-hidden="true"><Frog /></span>
            <span>frogConvert</span>
          </a>
        </header>
        <main className="error-page">
          <div className="frog-emoji" aria-hidden="true"><Frog /></div>
          <p className="error-code" aria-label="Error 404">404</p>
          <h1 className="error-title">Ribbit! This page hopped away.</h1>
          <p className="error-body">The URL you're looking for doesn't exist. Maybe the frog ate it.</p>
          <a href="/" className="btn-home"><span aria-hidden="true">←</span> Back to frogConvert</a>
        </main>
        <script dangerouslySetInnerHTML={{ __html: HOP_SCRIPT }} />
      </body>
    </html>
  );
}

export const notFoundHtml = (): string => `<!DOCTYPE html>\n${renderToStaticMarkup(<NotFoundPage />)}\n`;
