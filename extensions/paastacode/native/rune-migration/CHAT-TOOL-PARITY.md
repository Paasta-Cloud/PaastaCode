# Rune 2.6.4: first Paasta chat/tool parity seam

## Source audit (not end-to-end migration)

The upstream desktop composer in `packages/desktop/apps/desktop/src/session/inbox/send.rs` generates a user-message ID in `Prompt.id`, assembles the prompt, and journals the live send. The Rust client in `packages/desktop/crates/opencode-kit/src/client.rs` (`apply_choice`, `post_prepared`, `write_bytes`) applies the selected agent/model before dispatch to `POST /api/session/{session}/prompt`. It accepts a JSON envelope only when `data.id` exists and matches the submitted prompt ID. History deduplication and recovery depend on that ID. `client/hub.rs` and `client/sse/` consume the upstream **OpenCode application** `GET /api/event`, not the upstream model's Chat Completions SSE. Treat the two stream contracts separately.

Paasta's existing `src/opencode-v2-runtime-routes.mjs` takes the legacy app's `/session/{id}/prompt_async`, verifies its owned session/model/dispatch grant, and calls the real 2.6.4 `/api/session/{id}/model` + `/prompt`. It validates the returned session, user role, text and generated message ID, then returns `null` to its own caller. This is not a Rune UI response and must not be blindly exposed as a substitute for `/api/session/{id}/prompt` (nor should a bridge synthesize a user-message ID in a response). The Paasta About plugin and a launch smoke test demonstrate neither chat admission nor tool parity.

## Smallest shippable fixture slice

Keep Rune's native UI, outbox, transcript coordinator and native OpenCode application SSE intact. Put the Paasta gate behind the selected, isolated, application-owned OpenCode service. Bind its request to the exact native session, workspace, account revision, model and user-confirmed capability. Verify active subscription and use only that subscription transport with no wallet fallback; preserve an assigned client message ID end-to-end or report a visible send failure. Keep the existing turn-key deduplication semantics: a lost acknowledgement is not proof of failure; reconcile existing history by ID before permitting the user to retry. Do not pipe raw provider SSE into Rune, attach raw native prompts directly to the subscription, or turn the legacy app API into an unrestricted proxy.

First fixture should use a disposable workspace with 7 non-private lines and exactly the existing `paasta_scope_workspace_read` grant, a loopback mock upstream and no real credentials:

1. Native composer sends a fixed, known `msg_...` on a fresh isolated session. Mock model sees exactly one read tool, no `parallel_tool_calls` or `tool_choice`, no unrelated tool schemas, attachment, or source before the selected approved tool executes. Native acknowledgement echoes the exact ID; dropping the acknowledgement does not double-submit.
2. Mock emits a normal split-argument `tool_calls` turn. Only the exact approved file/range runs once. The second provider request carries matching tool ID, the verified string tool result, and no tool offers. Rust/desktop observes one completed typed tool receipt and the matching final visible assistant text through app events (or transcript reconciliation).
3. Re-run with normal typed in-band `stream_error` and disconnect before terminal. A partial input does not run; no final success/charged status is inferred, and no fallback request is issued. Refresh/reconnect does not repeat the model turn. A wrong or missing admission ID is also a rejected acknowledgement, not a completed native send.

The existing Node gateway regression commands below are baseline evidence, **not** tests of the new Rust desktop UI. Native composer/account/tool evidence requires an actual isolated Rune fixture build and should gate any live campaign.

```powershell
node --test test/opencode-v2-runtime-routes.test.mjs test/provider-stream-shape.test.mjs
```


## Offline executable fixture

`node --test native/rune-migration/offline-rune-chat-fixture.test.mjs` starts a loopback-only fake app service with a hard-coded synthetic prompt and read receipt. It exercises the exact `data.id` admission shape and app event types (`server.connected`, `session.prompted`, `session.tool.called`/`success`, `session.text.delta`, and terminal execution status). No model/SSE provider, project data, file reads, credentials, subprocess or application startup is involved. ACK-loss testing checks that a stored ID can be reconciled via history before retrying and that concurrent retransmissions of the exact ID/content are idempotent inside one fixture process. It does not show durability across restarts, actual Rune UI rendering, production auth/billing, or Rust/PaastaCode integration. Event failure is synthesized, not a provider protocol replay.

### Windows pinned executable bootstrap probe

An actual Windows dev candidate (`21008345d83d0b10ae8feeda062e640f2871dc939ad03bb9dea0a49a550a82a2`) was run against the fixture with an empty isolated profile and `--server <owned loopback> --no-local-server --no-plugins --live --snap <temporary PNG>`. It exited 0 and produced a 2560×1600 PNG (47,724 bytes). The local stub observed nine GET routes: `/api/session`, `/api/session/active`, `/api/project`, `/api/model`, `/api/provider`, `/api/agent`, `/api/config`, `/api/info`, and `/api/experimental/automation`. It saw neither `/api/event` nor a prompt POST, and recorded zero dispatches/tool runs. PNG success is evidence of native startup, not chat parity.

The narrow fixture intentionally rejects all bootstrap routes. Source `workspace/lifecycle/launch/boot.rs` confirms the first three Tier-0 envelopes (project, paginated session index, active sessions) are used as discovery proof; Tier-1 model/provider/agent/config readings supply picker choices. Next add those fixed synthetic responses to a separate disposable fixture, seed one owned project/session and one fake model/agent, then require an accepted event stream before attempting the composer. `--live --snap` performs synchronous bootstrap and screenshots rather than submitting composer input. The source also scopes `--session` handling in `workspace/lifecycle/launch/boot/evict.rs` to the sidecar (or wasm) path; do not assume the flag alone can select the remote-only loopback session. For an end-to-end attempt, use a test-only gated fixture interaction on the candidate-owned window (or an upstream headless composer test entrypoint if verified), never global keyboard automation. Require one actual `POST /api/session/{id}/prompt`, matching acknowledgement/history ID, one tool receipt and visible final text; repeat with the dropped-ACK and incomplete-tool variants. None of those was inferred from the native startup probe.
