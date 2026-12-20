# OpenCode 2.6.4 compatibility gate

The Windows x64 development launcher and newly built Windows x64 Electron desktop packages select OpenCode 2.6.4 with a separate persistent profile. Existing installed releases are not modified by the packaging command. Hosted workspaces, the standalone portable web/CLI bundle, VSIX, and other desktop platforms retain their existing engine selection. OpenCode 2.6.4 is distributed under `@opencode/cli` rather than `opencode-ai`; the tagged source ZIP is not an executable.

Use the [official 2.6.4 release](https://github.com/anomalyco/opencode/releases/tag/v2.6.4) or the pinned [Windows CLI binary package](https://www.npmjs.com/package/@opencode/cli-windows-x64/v/2.6.4). Verify the package integrity against npm before extracting its one executable into a separate temporary directory. Do not copy it over `engine/opencode.exe` or change the active dependency while the following probe reports `migration-required`:

```powershell
node scripts/probe-opencode-core.mjs 'C:\path\to\official\opencode.exe'
```

The probe starts an isolated loopback process from the supplied absolute binary path, using a fresh home/config/data/cache, random Basic password, and no existing workspace, credentials or provider requests. It reports HTTP status, media type and data shape, not account/session contents. For 2.6.4 it can also create/read/list a synthetic local session. An exit code of 2 prevents accidental adoption of an incompatible core.

Observed on Windows: 1.19.0 serves JSON on `/global/health`, `/path`, `/session` and `/mcp`, and SSE on `/event`. With 2.6.4 those paths return HTML, even with HTTP 200; new `/api/info`, `/api/session` and `/api/mcp` serve JSON. Unauthenticated session requests were rejected by both binaries. A path prefix alone does not recover the old session, SSE and MCP contracts. See the [official migration guide](https://opencode.ai/docs/migrate-v1/).

The V2 adapter uses a separately verified transport, explicit tool boundaries and a distinct profile. Legacy endpoints are not emulated by replacing the V1 binary in place.

The fail-closed loopback readiness check and the [middle-truncation behavior](https://github.com/anomalyco/opencode/releases/tag/v2.6.4) adapted to oversized read-only workspace batch results are PaastaCode changes independent of what a package installs.


## Executable migration lab and history safety

The versioned lab in `src/opencode-v2-lab.mjs` starts a separately supplied OpenCode 2.6.4 binary with a fresh home and database, and exposes a bounded authenticated loopback client. It is not the normal app process. Set both `PAASTACODE_V2_LAB_BINARY` and `PAASTA_OPENCODE_V2_LAB_BINARY` to that official binary to run the Windows native acceptance checks:

```powershell
node --test test/opencode-v2-lab.test.mjs test/opencode-v2-events-adapter.test.mjs test/opencode-v2-session-adapter.test.mjs
```

The current adapters cover isolated owned session lifecycle, message shape validation, and durable create/rename/delete notifications. The isolated Windows app-server fixture returns a native V2 text exchange through the existing PaastaCode history endpoint, recovers a visible chronological tail, and rejects foreign history. The native engine can also stream via both provider routes through the existing budget relay, with a synthetic upstream, strict session-bound admission, and output caps. The test verifies request routing and admission, not real commercial receipts, a complete desktop turn, or tool permission parity. Unknown or unsupported transcript kinds remain errors, not silent omissions.

For history, first create a local online SQLite backup from the verified account using the helper in src/opencode-v2-history-snapshot.mjs. Its Windows fixture proves that committed WAL transactions are included, uncommitted changes are excluded, and the original database and WAL remain unchanged. Rehearse native V2 conversion only on a separate copy of the snapshot with no provider credentials. Keep the unmodified V1 backup and verify V2 message identities, timestamps, visible text, tool outputs, and embedded attachment bytes entirely locally. Native V2 may produce extra internal rows; matching counts alone do not prove preservation. Do not send legacy messages to a model for import. Do not switch a live profile based solely on a successful history conversion.

## Desktop package and remaining release checks

For a local Windows x64 Electron package, place the official executable at `engine-v2/opencode.exe` or set `PAASTACODE_WINDOWS_V2_BINARY` to its absolute path. `npm run package:desktop` verifies the pinned size and SHA-256, records `paastaDesktopEngine` in the packaged app manifest, unpacks only the V2 OpenCode engine, and verifies the shipped file again after Electron Builder. Code signing leaves the pinned upstream binary unchanged. Release CI fetches the exact upstream Windows x64 npm package without running its scripts and runs the isolated candidate gate before packaging. The V2 desktop package refuses missing or completely different engine bytes; it does not include a hidden V1 fallback. A local `--dir` build can be requested with `PAASTACODE_PACKAGE_DIR_ONLY=1` without installing the result.

Before a signed public release or a claim of full parity, exercise the actual Windows entry point in a disposable profile with the packaged binary and check these independently:

- Open and paginate migrated transcripts, including ordinary messages, completed and failed tools, attachments and compacted turns; preserve original IDs.
- Complete and cancel a streamed model turn via the Paasta relay, exercising both supported provider routes and checking usage/charge attribution and account boundaries.
- Run a tool that asks for approval, accept and reject it, and verify persisted access rules, isolated workspaces, task teams and MCP connections.
- Ensure no session is busy when taking a final fresh snapshot; start V2 from its own data directory. Keep both data directories and a documented fallback. After new V2 writes, never silently fall back to V1 with a stale history.

The Windows x64 default does not imply all legacy capabilities or real billing routes have been certified. Unsupported tool, integration, or prompt features remain explicit restrictions; the package does not switch engines to fill a gap. The original V1 data is retained, and new V2 changes must not be silently lost by reverting to that snapshot.

## Windows candidate acceptance command

Run this against a separately supplied absolute path to the executable from the official Windows x64 package:

```powershell
node scripts/check-opencode-candidate.mjs 'C:\path\to\candidate\opencode.exe'
```

This command copies the candidate into a disposable local directory, verifies the same pinned executable digest as the current runtime, then checks the reported version, authenticated V2 APIs, and isolated fixtures for sessions/events, migrated history, provider bridging, and scoped approvals/tools. Real account settings, project files and history are not inputs; migration fixtures use synthetic local folders. It emits JSON without paths, provider payloads, native logs, or tokens. Any skipped or cancelled fixture fails the acceptance gate.

Exit code 0 means the currently supported candidate passed the isolated checks. Code 1 means invalid input, 2 means platform or candidate not supported/verified, 3 means the version/API smoke or verification could not complete, and 4 means at least one test group failed. Unknown executables are not run, even to ask their version. This is not an updater: it does not install a binary, switch the engine, or change an existing user profile. Accepting a future release requires explicitly reviewing its official artifact, updating the supported version and digest alongside necessary protocol adapters, and rerunning the gate. Passing this command does not attest commercial billing or unsupported production features.

The pinned artifact metadata (version, size, digest and adapter revision) lives in src/opencode-v2-contract.mjs. For a future upstream release, review the official artifact and migration contract, update the single audited pin on a development branch, run the candidate check, and only then promote it. It probes using fresh profiles and will not execute unknown binaries. The main-client test covers live session creation, images, approved tool returns, terminal previews, and a scoped team. The user's profile is not needed for this check.

The same gate is also available as npm run check:engine -- followed by the absolute candidate path.
