# Windows OpenCode 2.6.4 tool verification

Scope: Windows source launcher, isolated local workspace and account. A result counts as execution only when the operation ran and its output or side effect was checked. A tool ID in a catalogue is not evidence that it ran.

| Route | Verified behavior | Boundary |
| --- | --- | --- |
| Desktop workspace | Real Electron source startup, editor, interactive terminal, embedded browser | Manual desktop controls; not equivalent to model-owned browser or shell access |
| Native model tools | Workspace inventory and explicit file-range read; call and result completed on the real engine | Exact in-scope tool and current workspace only |
| Local terminal broker | All ten catalogue entries actually run; test asserts the list equals the exercised actions | Local approved actions; not native shell dispatch |
| PaastaCode team routes | Planning team, single-file edit team and multi-file edit team reach the real native engine; approved fixture edits verified on disk | Model responses are simulated; no claim of legacy parallel team or normal-chat access to these routes |
| QA visual review | Native tool dispatch, desktop approval and result relay tested against a simulated vision provider; denial makes zero provider calls | Requires a distinct image-capable model on the active subscription; no live QA claim |
| Integrations | Configuration/status compatibility tested separately | No claim that every external MCP, custom skill or legacy chat tool executes on 2.6.4 |

Tool names and execution assertions live in `test/opencode-v2-primary.test.mjs`, `test/opencode-v2-workspace-*.test.mjs`, and `test/qa-vision-app.test.mjs`. Native cases are skipped if their binary environment variables are unset. For acceptance on the supported Windows host, set `PAASTA_OPENCODE_V2_LAB_BINARY`, `PAASTACODE_V2_LAB_BINARY`, `PAASTACODE_V2_LIVE_TEST_BINARY`, and `PAASTACODE_V2_BINARY` to the verified local OpenCode 2.6.4 binary and run:

```powershell
node --test --test-concurrency=2 test/opencode-v2*.test.mjs test/qa-vision-app.test.mjs test/qa-vision-review.test.mjs test/direct-pdf.test.mjs
```

A passing run with those binaries checks the client, not the availability of any paid service. Do not equate this with 1.x tool parity. In particular, arbitrary native shell commands, general MCP execution, and automatic coding teams are not verified as active in ordinary V2 chat. The explicitly scoped question route is documented below.

## Live subscription regression, 2026-12-19

- On the active GLM 5.3 Flash subscription, the exact workspace inventory request returned HTTP 404 `provider_model_unavailable` with `parallel_tool_calls: false`. Removing only that field gave HTTP 200 and a completed tool call. Qwen also rejected the explicit flag. The V2 bridge now omits it; the client still enforces an exact schema and an at-most-one-result lease.
- The relay settles a lease when its own upstream request fails or finishes without a tool, so a failed tool turn cannot lock another conversation. The native integration test rejects a scoped turn, submits another turn, then verifies that declining to use an offered tool also releases the lease.
- The live GLM planning team, single edit and single-file edit team completed; the edit reviews were checked against disposable fixture bytes before and after application.
- After removing the flag, live GLM completed both the workspace inventory and explicit file read, including the actual broker result and a final Chat Completions stop. A Qwen subscription run independently completed the read and applied two reviewed fixture edits after three model responses.
- Live QA for a secondary vision model remains unavailable on this subscription because the active-key catalogue has no verified image-input model. Synthetic QA still exercises consent and the scoped broker. Legacy features that are not enabled in the V2 application are not counted as passed.

## Explicit chat tools added to the 2.6.4 Windows route

The ordinary local composer exposes these operations only for an explicit current user request. The model cannot choose paths, widen an approved range or substitute a destination for these requests.

| Example | Result |
| --- | --- |
| `read src/app.js:1-5, src/state.js:3-6` | Selected source ranges, in parallel, in one tool reply |
| `find "render" in src/app.js, src/state.js` | Line numbers only in the named files |
| `imports: src/app.js` / `outline: src/app.js` | Static import specifiers or declaration names and line numbers |
| `metadata: src/app.js` | Byte and line counts |
| `dependencies: package.json` | Direct dependency names and safe registry versions |
| `build log: build.log` | Grouped diagnostics without raw log text |
| `/checks` | Application Node version and basic package/TypeScript metadata; no project scripts run |
| `/ask-user` or `ask me about scope` | One fixed, localized choice card; no free-text or credentials |
| `/dicode-context 100 2 3 4` | Capacity, system tokens, message tokens, output tokens |
| `/dicode-cost 1000000 2000000 1.5 0.75 3` | Input/output tokens, rates per million, and call count |

The two Dicode commands send only their explicit numeric values to the fixed, public Dicode tool when it is enabled. No credentials, project contents, model arguments, or raw remote text cross the public-tool boundary. Stopping a turn revokes the outstanding lease before the native session is interrupted.

These are not unrestricted shell/browser actions, custom MCP, arbitrary agent questions, or automatic parallel coding teams. No silent fallback to the previous engine is involved.

## Additional reviewed local entry points

- `/team <brief>` opens the local V2 planning team review. Choose a 2-request test plan or a 3-request implementation plan and approve that exact budget of requests. The current planning workers run sequentially; they do not execute commands or change files.
- `/test-file <relative.test.mjs>` previews a single Node test file and runs it only after another trusted user click. This executes test code from the current project; it is not model-owned terminal access.
- `@skill:paasta-test-planning` (or `/skill paasta-test-planning <brief>`) supplies first-party text guidance for the current tool turn only. The palette lists only enabled bundled skills on V2. A skill cannot grant code execution or networking.
- `/project-context <request>` explicitly consults the current account and project's saved notes. The new engine does not auto-send notes; the tool rejects stale, linked, oversized, or obviously sensitive files.
- `/vibefarsi-theme graphite` reads only verified public color values via the enabled bundled connector. No raw CSS or untrusted provider instructions enter the model.

V2 still does not provide generic custom MCP dispatch, unreviewed autonomous shell or browser control, or automatic parallel coding teams. The reviewed commands above do not fall back to V1.

## Reviewed parallel edit proposals and local MCP catalogue

- `/edit-team <brief>` asks for 2–4 exact project-relative file paths and their line numbers. One planner receives filenames and a brief, then up to two isolated writers work concurrently. Each writer sees its selected line only. The dialog shows the exact maximum model-request count before consent and requires a separate click to apply the combined patch. A failed, stale, or cancelled batch publishes no edits. There is no automatic paid retry when the provider rejects concurrency. Paasta support confirmed one active request across the Basic account. Subscription team reviews are sequential in the UI and backend; a parallel proposal is refused locally before any model calls. Parallel mode is offered only on an already-selected wallet route, with no automatic billing switch. The reported wallet rate of 60 requests per minute is not a concurrency guarantee. If Paasta returns x-paasta-diagnostic-id on a worker error, that ID appears in the parent chat diagnostic report, separate from a generation ID.
- `/syntax src/example.js` checks the syntax of the selected JavaScript file with the fixed Node check action. It never runs project code. `/test-file` remains the separate reviewed path when a developer actually wants to execute a test file.
- `/mcp-local http://127.0.0.1:PORT/mcp` is a local-custom-service discovery dialog, not a tool runner. It requires the exact address review first, then lists tool names and parameter counts. No `tools/call`, credentials, redirects, SSE or arbitrary remote endpoint is exposed.

The native acceptance fixture proves two overlapping writer requests (neither will finish until the other starts), no change before approval, one-time application, duplicate approval rejection, and no credentials or tool calls on the local MCP catalogue.

## Later live Windows regression, 2026-12-19

- Source Electron with engine 2.6.4 opened the editor, native terminal and embedded browser under a separate profile. Seven Edge browser regressions exercised the reviewed controls.
- Live GLM confirmed syntax validation and one reviewed edit; live Qwen confirmed inventory, exact-line read and scoped bundled skill. An incomplete GLM batch and a rejected Qwen planner did not publish edits.
- The planner now specifies the exact flat JSON output shape with stable per-file keys. A fresh Qwen Coder Next run returned three complete HTTP 200 responses and applied both reviewed fixture edits after confirmation. A separate live concurrent run overlapped two writers; Paasta returned HTTP 429 subscription_concurrency for one writer, and both files stayed byte-for-byte unchanged.
- Direct PDF extraction succeeded on GLM and did not store the file bytes in chat history. The refreshed same-key catalogue offered nine image-input models. With a fixture primary response and the real desktop broker, the selected secondary DeepSeek vision model returned valid QA observations over HTTP 200 from a synthetic JPEG. The declined approval sent no request. This is not a claim that the primary live model has passed automatic QA selection.
- Confirmed receipts for successful requests showed zero wallet charge on the active subscription. A timed-out experiment still had a pending receipt when checked; no claim is made about the exact count of credits consumed.

## Direct image input on Basic subscription

In a new Build message, select a verified subscription model and attach one original PNG, JPEG or WebP of at most 4 MB, optionally with text. The same-key subscription catalogue determines availability. The raw attachment is inserted only into that one Chat Completions user message as image_url and is not saved in local chat history or the disk draft. This does not switch billing routes or automatically upload other files.

The live GLM 5.3 Flash Basic-subscription test received HTTP 200 and correctly identified the order of two synthetic colored rectangles. The receipt showed zero wallet charge. The browser fixture checked original bytes and rejection without fallback on model change.

## Live wallet concurrency verification

A separate temporary, model-restricted pay-as-you-go key was used only for the disposable native OpenCode 2.6.4 test, without changing the app account from subscription. On Qwen Coder Next, two file writers overlapped, all three calls completed with HTTP 200 and a terminal stop, and both files changed only after approval. Final wallet receipts: 25 + 22 + 23 = 70 toman. The earlier smaller temporary key hit HTTP 402 before any edits. Both temporary keys were revoked. This verifies the wallet-backed workflow on the synthetic test, not unlimited concurrency or a per-chat wallet selector in the ordinary app.

## In-app single-run wallet and local calculator verification

From the local V2 /edit-team review, a separately capped ordinary Paasta API key can be used to quote one explicit wallet-funded parallel team run while the usual account stays on subscription. The quote is an estimate based on checked rates and app limits, not the provider key spending cap. The key stays in local process memory for at most the short quote/run; the one-use approval ticket does not contain it. The optional wallet route makes bounded text-only Chat Completions calls; it does not switch ordinary chat billing.

Live Qwen Coder Next in the app route: three completed HTTP 200 responses, two overlapping writers, two fixture files changed only after approval, ticket replay refused, confirmed wallet receipt total 61 toman, account still on subscription, test key revoked.

/mcp-local-calc adds manual, explicitly approved local MCP arithmetic. Exact literal loopback address, exact add/sum schema, exact two numeric arguments and an independently verified numeric result. This is not arbitrary MCP dispatch or autonomous shell access.
