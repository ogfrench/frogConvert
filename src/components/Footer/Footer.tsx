/**
 * The footer under all three workspaces. Static, so it is rendered into
 * index.html at build time and ships no JavaScript.
 */
export function Footer() {
    return (
        <footer id="page-footer" className="entrance d7">
            <div className="footer-content">
                <div className="footer-text">
                    <span className="footer-credit">
                        {"designed by "}
                        <span className="footer-signature">
                            François
                            <svg data-fpe-mark="" className="footer-fpe-mark" aria-hidden="true" focusable="false" viewBox="0 0 293 250" fill="currentColor">
                                <path fillRule="evenodd" d="M0 0H293V148H168V205H293V250H124V148H46V102H124V45H0Z M168 45H249V102H168Z" />
                            </svg>
                        </span>
                    </span>
                    <nav className="footer-links" aria-label="Footer navigation">
                        <a id="footer-docs-link" href="/docs/index.html">Docs</a>
                        <a href="/docs/index.html#TERMS.md">Terms</a>
                        <a href="/docs/index.html#SECURITY.md">Privacy</a>
                        <a href="/docs/index.html#ATTRIBUTION.md">Attribution</a>
                        <a href="https://frogquiz.xyz/" target="_blank" rel="noopener noreferrer">frogQuiz</a>
                    </nav>
                </div>
            </div>
        </footer>
    );
}
