# Persistent release delivery

## Persistent delivery and exact-byte retrieval (mandatory)

Published deliverables must have a durable, versioned canonical location appropriate
to their access policy (normally release assets). Temporary CI artifacts are
for candidates, evidence, inter-job handoffs or authorized transfer only. Never
make an advertised published download depend on artifact retention. Keep retention
proportionate to purpose and rights; do not extend every artifact to solve a
retrieval failure.

Before changing a distribution route, inspect actual published asset metadata,
the repository's existing checksum or asset-pin contract, and the receiving host's
binary-transfer capabilities. Prefer direct authenticated release retrieval. If
the host cannot retrieve binary assets, keep a scoped, read-only on-demand
transfer of exact published bytes; never rebuild a published package merely to
recover it. Verify the actual downloaded file against its published SHA-256,
size, source revision and expected edition. Do not equate release metadata or
a link with a successful download. Distinguish stored versions from currently
authorized installation versions; preserve withdrawal and historical rollback
restrictions. Do not widen recipients or introduce a general private asset proxy
to avoid an expired transfer.

Prove retrieval independently of the original build artifact (including after
expiry), and verify that the host can consume those exact bytes. Negative tests
must reject a missing/corrupt asset, wrong edition, unauthorized recipient and
ineligible version where applicable. When a host cannot perform the transfer,
record that boundary and retain the supported fallback; never claim it works.

Stage and verify a draft's complete asset set before publication where supported;
after publication, download and verify asset checksums and tag identity again.
Reconcile draft recovery with native release immutability and withdrawal rules
before enabling stronger settings. Release publication does not update accounts.
