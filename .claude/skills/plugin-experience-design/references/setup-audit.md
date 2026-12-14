# Configuration and drift audit

1. Read the actual repository instructions, manifests, setup and sync scripts,
   project settings, hooks and MCP declarations. Check the installed inventory,
   local overrides and permission scopes only on explicitly connected hosts.
   Label config-only evidence; a listed plugin is not an installed plugin.
2. Trace the version and source pins through setup, update and downstream sync.
   Compare user-scope copies with namespaced plugin skills for duplicate routing.
   Check unexpected write permissions, credential scope, unreviewed updates and
   whether a public artifact would expose private project details.
3. Keep the audit read-only unless a change is authorized. Do not run installers
   from unreviewed sources. Preserve user-owned settings, recommend the smallest
   correction and name affected users or repos, the verification path and rollback.
   Report unavailable local checks as unverified, not configured.
