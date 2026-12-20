# Control and data paths

`aura-runtime → aura-ledger → capped Evolution projection → scoped store → GET /api/aura/evolution → cards`.

`POST /api/aura/evolution/start → scoped experiment → immutable built-in fixtures → up to four workers → separate deterministic verifier → paired aggregate → scoped store → cards`.

The two paths do not change the normal AURA routing or budget model. The collector does not block the main response, and record errors do not fail a chat. Existing OpenCode remains authoritative for tools and compaction. The laboratory has no provider or deployment capability. Server validates local capability plus workspace and account; hosted/cloud runs do not activate Evolution. Unknown fields are null. Disk stores only aggregate run metadata and typed evidence, not raw prompt, tool payloads, native session, or provider request ID.
