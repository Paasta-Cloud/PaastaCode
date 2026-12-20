# AURA context, compaction and cache

## Audit

PaastaCode starts the pinned OpenCode 1.19 engine. Normal turns are dispatched by the existing local session server; OpenCode assembles system/project instructions, tools and the transcript. `GET /api/context` uses that same account/workspace's transcript. The app does not import the upstream Bun workspace.

Two synthetic-provider experiments against the pinned Windows executable verified:
- When a measured 31,000-token input pressures a 32,000-token context, OpenCode emits an automatic compaction marker, sends a separate summary request with no tools, then resumes the same task from the summary. An earlier real read-tool result entered the summary input, but no orphaned tool result, old raw text or automatic tool replay appeared in the post-summary request. The original conversation still showed the raw transcript.
- `experimental.session.compacting` accepts a static additive checklist from a bundled local plugin. The canary integration preserves the native structured prompt. The checklist is absent from normal request messages. A same-model fixture holding model, permissions and tools fixed produced byte-identical serialized system messages and tool definitions through several ordinary requests. This is a stability test, not a provider cache-hit benchmark.

## Production behavior

- `conversation-context.mjs`: reports budget estimates, actual engine-measured usage when available, structural summary coverage and restore metadata. `context-budget.mjs`: calculates advisory output, tool-response and safety reserves; a fixed 80% ratio isn't a gate. Unknown limits or absent usage remain distinguishable.
- Each completed checkpoint retains the pre-compaction transcript. The canary asks the summarizer to carry exact goals, constraints, code paths/symbols, decisions, approval scope, failures, verification evidence and next actions; it never includes fresh private data and has no tool access. It does not create workspace snapshots. Heading detection is structure-only, not a guarantee of preserved facts. The engine's own context limit, summary and continuation safety are unchanged.
- Under continued measured pressure after two consecutive compactions of the current model, the advisory suggests reviewing context growth rather than blindly compacting again. It does not retry, stop tasks, change a quota or dispatch a paid request.
- Hook activation requires `runtime.auraCompaction === true`. The loader reads only the known packaged source and writes a verified content-addressed file under the already-private engine state so an external executable does not need to resolve inside Electron's ASAR archive. On missing/corrupt bundle or failed materialization, the original native compactor remains available. The runtime revision hashes every `src/*.mjs` and package staging includes all of `src`.
- Prompt cache is provider- and model-scoped, not local cache. Cached input still uses the context window. Native compaction can flatten old messages and use a different summary-system prefix; do not assume normal-prefix cache reuse on a summary or transferable cache across models/sessions. No unsupported cache flags or provider settings are sent.
- Legacy normalized engine counters conflate unsupported/unreported cache with zero. The cache advisory shows only evidenced positive read/write numbers and ratios; unknown zero/miss cause stays null. Cost uses known published current tariffs on observed tokens and is not an authoritative debit. The optional raw receipt pipeline can independently describe explicitly reported zeros.

## Validation

Run `node --test test/conversation-context.test.mjs`. Fixtures are localhost, use a throwaway workspace, and never reach a paid provider. The integration checks stable ordinary prefixes, native manual/auto summary, compactor no-tool policy, continuity and unchanged transcript, cache math, and restoration to a fresh branch without touching files or sending a model request. The test does not claim token savings, API provider cache hit rates or Linux GUI behavior.
