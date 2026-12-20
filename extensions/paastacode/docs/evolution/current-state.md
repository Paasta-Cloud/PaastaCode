# Pre-change audit

| Capability | Finding before Evolution | Evidence |
| --- | --- | --- |
| Runtime/adapters/session | Implemented for local Paasta on pinned OpenCode | `src/server.mjs`, `src/runtime.mjs`, `src/aura-runtime.mjs`, `test/aura-canary-engine.test.mjs` |
| Router and scoped outcome sampling | Implemented for advisory routing; not a comparative laboratory | `src/aura-router.mjs`, `src/aura-routing-history.mjs` |
| Context, compaction, cache | Partial; native compaction and cache accounting, no cross-policy comparisons beforehand | `src/conversation-context.mjs`, `src/aura-compaction-plugin.mjs` |
| Memory | Implemented for user-confirmed scoped notes; no automatic retrieval experiment | `src/aura-memory.mjs` |
| Receipt coverage | Partial: captured official receipts; complete end-to-end attribution unavailable | `src/aura-billing.mjs`, `src/aura-ledger.mjs` |
| Existing tools, MCP and team manager | Implemented for normal operation. Existing team worktrees are not a benchmark security sandbox. | `src/integrations.mjs`, `src/coding-team.mjs`, associated tests |
| Independent verification | Partial: trusted actor path and engine-observed checks existed, not a held-out evaluation service | `src/aura-evidence.mjs` |
| Laboratory and rollout | Missing before this phase | No Lab routes or source modules in baseline |
| Repository revision | Unverified: working source snapshot has no .git | `git rev-parse --show-toplevel` failed. `runtimeRevision()` hashes source for broker compatibility, not a substitute commit ID. |
