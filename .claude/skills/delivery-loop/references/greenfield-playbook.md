# Greenfield Playbook

Optional Delivery Loop reference. Its effect on agent outcomes has not been established by a matched evaluation.

Use only for a complex new product or when a material product decision remains unresolved. Do not load it for routine work or a tightly specified local change. This is an optional expansion of the existing Frame–Propose–Evaluate loop, not a second framework or a fixed sequence of gates. A small bugfix or known local change does not need discovery, a prototype or a separate specification.

## Frame the decisions that matter

Read the available brief, source, constraints and prior decisions first. Identify target users, intended outcome, core journeys, constraints, non-goals, acceptance and unresolved assumptions. Interview the user about decisions that materially change the product; group questions and offer a recommended default when appropriate. Do not repeat known answers or ask the user to choose routine implementation details. If the requirements are already sufficient, proceed.

Keep the accepted outcome and decisions in the owning PR, or a durable brief before a PR exists. For a new product, seed a small Product Passport when real capabilities and implementation paths exist; do not invent a complete map before code.

## Propose and evaluate the experience

When a user-facing design is uncertain, make a small executable interactive prototype of the core journeys with representative content, states, accessibility and target screen sizes. Use the existing stack or a small disposable HTML/CSS/JS prototype when appropriate. Compare meaningful alternatives only where a decision benefits. Ask for feedback on the flow and assumptions, not decorative variation. Inspect the actual render and interactions with Visual Loop; label missing browser or runtime access.

A prototype can establish design acceptance and reveal requirements. It cannot prove production auth, persistence, concurrency, integrations, deployment or other absent boundaries. Record what is real, simulated or unknown. Decide whether to retain sound prototype code or isolate it from production. Do not silently replace an existing accepted product with a prototype.

## Deliver in viable slices

Prefer the smallest meaningful user journey through the affected layers. Agree shared contracts and necessary infrastructure first; do not force a UI-first slice when a migration or security prerequisite must precede it. A slice might include UI, validation, authorization, service and durable state. Prove a success path, a relevant failure path and integration behavior before expanding the next slice. Use Test Strategy to select sufficient proof and Product Passport to trace ownership. Keep the existing app's conventions and one accountable executive.

## Reframe instead of accumulating workarounds

If observed behavior disproves an assumption, reframe. Fix local defects in the owning layer. For repeated workarounds, inspect architecture and dependencies. If the proposed approach no longer fits the accepted outcome, compare repair, a smaller replacement or a fresh prototype in isolation. Preserve the last accepted version, data, tests and a rollback path. Do not destroy working code, reset shared history, loosen tests or expand scope without authority. Reuse verified learning and acceptance criteria in the next proposal.

Report decisions, prototype limitations, completed slices, exact proof and the next authorized action. FPE remains iterative and proportional throughout.
