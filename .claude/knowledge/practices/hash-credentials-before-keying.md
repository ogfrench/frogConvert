---
id: hash-credentials-before-keying
type: practice
summary: Do not reuse credentials as record keys; use a separate identifier or a keyed digest.
concern: security
stack: [any]
severity: should
last_verified: 2026-10-26
status: active
derived_from: [2026-10-26-never-key-records-by-a-credential]
---

Prefer an independent ID. If stable linkage is necessary, use HMAC with a key stored separately. Plain hashes of guessable values can be reversed by enumeration. Check logs, dumps and reports.
