# Test selection matrix

For each affected behavior ask: what can fail, what assertion detects it, and what
simpler test would miss it? Avoid universal ratios such as 70/20/10.

| Changed surface | Start with | Expand when |
| --- | --- | --- |
| Pure function, parser, validation | Table-driven unit and invalid-input assertions | Serialization or real dependency semantics differ |
| API/HTTP route, error response | API integration with real auth and negative cases | User session and browser navigation cross boundaries |
| SQL, migration, transactions | Disposable real database, constraints, concurrency and rollback checks | Deployment sequence or multiple processes change behavior |
| Tool/MCP protocol or package | Contract handshake, manifest, archive content and checksums | Client/host loading, permissions or actual tool effects are at risk |
| Authentication or authorization | Wrong-account, anonymous, expired, refresh and revocation checks | Cookies, redirects, CORS and login UX need real browser proof |
| UI interaction or accessibility | Focused built-browser journey for user-visible changes; component assertions for isolated behavior | Layout, hydration, navigation or persistence can break |
| Visual design and animations | Real screenshots at relevant widths/themes; reduced-motion | Export and rendered output disagree or motion is consequential |
| Queue, websockets, live game | Deterministic state/concurrency integration | Reconnect and two actual clients must agree |
| File transformations | Real input/output round trip, metadata and negative cases | Native runtime, OS, printer or viewer affects fidelity |
| Release, security or config | Static validation plus staging/synthetic smoke | Actual host credentials, permissions, migration and recovery matter |

- Define expected outcomes and failure cases before implementation; reuse existing tests.
- Use the narrowest reliable test that can fail for the named regression. Add a real
  user journey when a narrower check would miss an integration or user-visible risk.
- Keep services you do not control out of routine PR checks. Test your side of the
  contract with a controlled substitute; if provider behavior is part of the release
  promise, run a separate authorized smoke check and record what it actually proves.
- Assert visible outcomes with semantic locators where possible. Retain the first
  failing trace when useful and record a pass on retry as flaky, not a clean pass.
- Do not generate post-hoc mock-heavy unit tests to confirm implementation details.
  A late regression must target an independent requirement or discovered defect.
- Check both success and meaningful refusal paths. Test requirements, not mock calls alone.
- E2E suite may be scheduled, but critical changes must validate the affected journey
  on the final candidate. Never declare a skipped suite green.
- An existing mandatory product gate remains mandatory even if this matrix suggests
  a cheaper strategy. Explicitly identify environment limitations and waivers.

## References

- [DORA: Test automation](https://dora.dev/capabilities/test-automation/)
- [DORA: AI across the software delivery lifecycle](https://dora.dev/insights/balancing-ai-tensions/)
- [Playwright: Best practices](https://playwright.dev/docs/best-practices)
- [Playwright: Test retries](https://playwright.dev/docs/test-retries)
