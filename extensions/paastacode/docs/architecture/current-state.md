# PaastaCode before AURA

Audit target: the Windows checkout of the PaastaCode extension, version 0.2.0-beta.26. The source snapshot has no usable Git metadata; baseline file hashes and local rollback copies were taken before edits.

| Layer | Current implementation / source of truth |
| --- | --- |
| Entry points | Electron shell, localhost web UI, CLI, workspace daemon; asset bundle is shared. |
| Request path | `web/app.js submitPrompt → web/hosted.js runtimeRequest → src/server.mjs POST /api/prompt → CodeRuntime.call('/session/:id/prompt_async')`. Request and account mutations are serialized. |
| Execution plane | OpenCode 1.19.0 embedded subprocess. It retains native tool sequencing, permissions, session storage, and context compaction. Paasta exposes account-scoped chat and Responses through separate adapter IDs. |
| Existing state | OpenCode native history, plus separate workspace-keyed private JSON for workflows, access, recency and cloud sync. No global migration of user state. |
| Billing | Paasta server remains authoritative for billing and quotas; exact tariffs and subscription weights where known, no client wallet switch. The engine's generic cost field is not a Paasta invoice. |
| Context | Native compaction, UI and branching implemented before AURA. Compaction retains visible transcript; branching restores conversation, not workspace files. |
| Knowledge | Project + account-scoped editable PROJECT.md. Existing project brief/index, MCP/skills and slash/UI remain. This is explicit user knowledge, not extracted or scored memory. |
| Tool authority | Existing review/full modes, plan deny-by-default, MCP private config, gated integrations. The full mode is not a verified OS-level filesystem/network sandbox. |
| Teams | Explicit teams and isolated Git worktrees exist in coding-team for supported projects. Not a generic or automatic swarm, not a fully verified production merge scheduler. |

Confirmed gaps: core dispatch options duplicated across ordinary submission and plan hand-off; no request-level durable idempotency/evidence for chat; no per-run Paasta usage ledger; no calibrated router; verification was mostly displayed as tool steps rather than distinct from task completion. Full evidence-quality benchmarking, workspace rollback and OS sandbox assurance remain unverified.

Pre-change baseline used the real pinned engine against a loopback fake provider, plus approved synthetic workflow, catalogue, and team fixtures. It does not measure live inference quality, billed savings, broader platforms, or production performance.
