# Native composer consent: offline boundary

The current Windows candidate is read-only. This additive file is a policy core, not a feature switch, a route, or a compiled part of that candidate.

## Where the pinned Rune source draws the boundary

- `apps/desktop/src/shell/view/composer.rs`: the ordinary host sends via `composer_send`, and the focused editor key handler also calls `send`. These host methods alone are not authorization: demo code, touch, queue controls, and restored work share lower-level methods. The first implementation should use a dedicated actual Send button callback, only in the Paasta subscription preview, not any generic App command or auto-invoked callback.
- `apps/desktop/src/session/inbox/send.rs`: `submit_mode_from` may hold for dictation/catalogue hydration or edit/steer queue entries. `send_prompt` assembles the definitive `Prompt` only after resolving files, comments, skills, secrets, model and a fresh `msg_` ID. The dedicated button must reject unsupported states before handing off; do not attach consent to generic `send_prompt`, held/deferred work, an outbox entry, or a draft that does not yet have an owned session.
- `crates/opencode-kit/src/prompt.rs`: text is `Prompt::body()`'s exact UTF-8 `text`, not display text; model is `metadata.model.{providerID,modelID}`. Use the platform SHA-256 implementation with those exact bytes and explicitly require provider `paasta`, no variant, command, metadata attachments, secrets, or queue.
- `src/rune-subscription-chat.mjs`: private parser accepts only the exact loopback `POST /api/session/{ses_id}/prompt` with that text-only object and a fresh `msg_` ID. It still requires a genuine explicit-send binding. A successful body envelope matches what the Rune HTTP client expects. Shape alone is never authorization.
- `src/rune-private-chat-preview.mjs`: the already-tested private gate accepts one matching session/message/model/digest for eight seconds; 5-hour/weekly read binding is not dispatch authority. A real host adapter must pass a read-only verified account/window/workspace generation, otherwise the Rust partial seam refuses wallet/unknown/stale state.
- Terminal proof is still not wired. The ordinary `/api/messages` projection discards assistant model and parent IDs. Use raw authenticated same-session engine evidence or an authoritative receipt binding accepted engine user ID and assistant parent/model; do not infer from the last row, count, or text. The text-only engine submission must bypass ambient tool/attachment approvals and allow only the same active subscription, never PAYG.

No HTTP listener, application launch, real login, new authorization, switch in billing mode, or model request is performed by this module or its tests.
