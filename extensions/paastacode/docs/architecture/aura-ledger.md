# AURA run ledger (v1)

## Audit and decision

The local HTTP server sends OpenCode `prompt_async` and reads the native engine session status and message transcript. Existing workflow/recency/sync records persist separately per workspace under PAASTACODE_HOME. The workspace supervisor admits one live server per workspace; account revisions and owned-session checks are handled by that server. Credential/state persistence uses Windows DPAPI for sensitive data. This ledger does not replace the engine`s transcript or duplicate its contents. It is not a cache, authoritative billing receipt, or a store for external effect arguments.

Store one metadata snapshot per project/account/session in the AURA state directory with a hashed scope, atomic temp-files and rename, Unix owner-only defaults, and an in-process per-file queue. Use the existing single-writer workspace lock; this local implementation is not a multi-process database. Snapshots contain schema version 1 and fail closed on unknown versions or parse failure. The filesystem is the durability boundary, not a distributed transaction. No credential protection claims are made for the ledger, since it is strictly metadata-only and does not store secrets.

## Contracts

- start({tenant, session, requestId, model, effort, mode, provider, route, baselineIds, nativePromptId?}): persist one immutable request identity before dispatch; duplicate returns the original run; a different request during an unresolved run returns conflict.
- findRequest({tenant,session,requestId}): scoped lookup, checking duplicates before an idle gate; no prompt, model call, or mutation.
- mark({tenant,session,id,status,errorClass?}): mark submitted after a known engine acknowledgement. For transport ambiguity, mark uncertain, do not send again. Definite non-execution may mark failed. Terminal states cannot be rewritten.
- observe({tenant,session,messages,busy,models,pricing,recovered?}): consume an engine snapshot; use the known native prompt identity (if supported), else bind exactly one fresh actual request behind the retained anchor. A changed or ambiguous transcript is not guessed. Engine-generated compaction, continuation and automatic plan handoff remain in the original run. Keep busy true while the coordinator is handling a plan-to-build handoff. On recovery reconcile only when genuinely idle; unresolved runs eventually become interrupted, not silently replayed.
- evidenceAnchor({tenant,session,id,messages}): internal locator for evidence collection; returns an existing native message ID only after matching the stored digest against the supplied owned transcript. No raw linkage is saved or publicly exposed.
- list({tenant,session}): newest first redacted summaries; hashed idempotency keys and native linkage are not exposed.

A bounded status-change trail stores each transition and timestamp, without duplicating matching polls. The lifecycle statuses are reserved, submitted, running, uncertain, completed, failed, cancelled and interrupted. Completed means the engine finished a response, not verified task success. UI/recovery must not advertise completion of tests or writes on this basis.

## Usage and limitations

Prefer native step-finish usage to the message rollup when both are available, otherwise use message-level usage. Output is visible plus reasoning tokens once; input includes cache read and cache write exactly once. Repeated polls replace the aggregate, not append duplicate counts. Tool counts reflect distinct engine call IDs or parts; statuses are limited to completed, error, running, pending and unknown. The ledger records counts, not tool names, arguments, or outputs. No untrusted message text, prompts, attachments, stderr, external errors, raw tenant, or native message IDs are persisted.

An estimate is emitted only if every observed model call has usable engine telemetry and a trusted tariff. Partial usage is marked by observed vs reported model counts and never billed or shown as a complete estimate. Subscription uses existing exact tariff weights; may resolve to an approximation from a published rounded weight. Wallet follows provider catalogue. Cache write tariff, infrastructure, external tools and unverified subagent costs are not estimated. Rate-version digests describe the observed tariff snapshot; costs do not masquerade as an invoice (billedCost is always null until an authenticated billing receipt is integrated). Terminal snapshot estimates remain unchanged on later catalogue refreshes. Initial tests use fixture data only; no production savings or pricing guarantees.
