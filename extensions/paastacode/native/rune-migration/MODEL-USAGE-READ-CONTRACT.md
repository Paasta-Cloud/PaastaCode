# Native model and usage read contract (revision 1)

`src/rune-model-usage-read.mjs` provides an additive read-only adapter for the trusted staged launcher. It does not expose a server route, listen on a socket, accept an origin, or change the generic startup bridge. It composes existing `/api/state` and `/api/account/overview` business shapes through trusted in-process callbacks only. Fresh/shadow migration fixtures should use synthetic values, not the signed-in account.

## Trusted caller

`readRuneModelUsage({approved, readState, readOverview, scopeCurrent, signal})`:

- `approved` must be exactly `true`. Callbacks are private to the app host, never renderer input. `scopeCurrent(null)` must attest the approved in-process app instance and current credential generation before first read. When passed `{accountId,tenantId,revision}` it also verifies the exact approved owner/tenant/revision. Runtime replacement, disconnect/sign-out or credential/tenant rotation invalidates the guard.
- Both callbacks receive `{scope,signal}` and return `{scope:{accountId,tenantId,revision},value}`. The first state callback receives `scope:null`; all subsequent reads receive the attested scope. A launcher implementing these callbacks must attest the scope at the actual authorized read boundary, not infer ownership by copying the requested scope. The legacy overview response omits IDs; its private request-bound auth/revision guard must provide the attestation. Do not mix independently fetched, cached, or imported account payloads.
- The adapter verifies state body account and revision against each attestation; it reads state again before handing over the projected view. Mixed owner, tenant, revision, or changed funding mode are rejected without partial rows. Host transport must abort outstanding reads with the supplied signal and clear the rendered snapshot on scope changes; this pure adapter does not store results.

## Native value

A revision-1 envelope has `{schemaVersion:1,status,readOnly:true,dispatchEnabled:false,walletFallback:false,view}`. `status` is `ready`, `not-authorized`, `setup-required`, `stale-context`, `cancelled`, or `unavailable`. `view` is `null` unless `ready`; do not render old data in a non-ready state.

`view` contains:
- `activeMode`: `subscription`, `payg`, or `paused`. This is display state, not a way to switch modes.
- `groups.subscription` and `groups.wallet`: separate arrays of up to 200 rows with `id`, `name`, `provider`, `group`, `categories`, `capabilities`, `badges`, `price`, `rates`, `weight`, `eligibleOnLegacyRoute`, `selectable:false`, and `previewOnly:true`. Treat dynamic strings as text. IDs are bounded and duplicated IDs dropped. Keep subscription and wallet lists visually separate. `capabilities` uses `image`, `file`, `tools`, `webSearch`; `webSearch` is not inferred from generic tool support or workspace search. A badge documents the verified route, not a native dispatch grant.
- `price`: `null` (unknown) or `{value,unit,tokens,inputShare,outputShare,cacheShare,estimate}` with `unit` = `credits` or `toman`; reference is 1,000,000 tokens, 90% input, 10% output, no cache. No comparison across different units; not a quote, receipt or actual charge. Wallet `rates` are source tariff per million, not subscription pricing. Inactive/missing subscription weight does not borrow wallet pricing. Wallet reference continues display-only.
- `quota.{burst,week,period}`: `null` if unknown or not a verified active subscription; otherwise `{total,used,remaining,resetAt,unit:"credits"}` with individually nullable values. `quotaMeta:{burstSeconds,verifiedFiveHour}` only permits the five-hour label if `burstSeconds===18000`. Prefer a neutral burst label otherwise. There is no account identity, wallet balance or credential in the envelope.

## Verification

`node --test test/rune-model-picker-data.test.mjs test/rune-model-usage-read.test.mjs` is synthetic-only. Before claiming native integration, exercise a UI consumer with this exact projection and invalidation events on the staged Rune and verify no dispatch controls are activated. The additive adapter is not yet a registered native consumer or a live-read claim.
