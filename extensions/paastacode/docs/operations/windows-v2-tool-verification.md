# Windows V2 operational tool verification

Scope: Windows source launcher, local OpenCode 2.6.4, disposable project roots. A native binary can be exercised with a synthetic provider without using a real account or incurring a charge. Engine wiring is distinct from the user reviewing a UI action and from actions sent by a model.

| Capability | Available in local V2 | Boundary / evidence |
| --- | --- | --- |
| Terminal / project checks | Ten reviewed actions: Node version and help; JS module or CommonJS syntax; one caller-selected Node test file; package and TS config summaries; source tree, declarations and imports. | A short-lived, session-scoped, one-use approval covers only the reviewed action and source. Syntax checking does not execute source; the Node test action does, after explicit review. Outside, secret and linked files, changed bytes and arbitrary commands are rejected. No general shell, arbitrary arguments, generic script execution, or unrestricted installer. |
| Filesystem | Inventory, approved file-range reads, and reviewed exact replacement (single file or reviewed batch of 2–4). | Inventory excludes hidden/secret/linked entries; read binds source/range/digest; apply binds exact preview and never writes before approval. Covers source edits, not unrestricted create/delete or general filesystem access. |
| Start, show, check, stop | Managed static preview supports start/show/check/restart/stop. A reviewed Windows Python ASGI backend preview supports start/show/stop and internal owned readiness/status. | Python recipe requires a real local project venv and existing Uvicorn, targets server.py:app, binds the owned child to 127.0.0.1 and requires GET /api/status returning JSON ok:true. The temporary listener is closed on owned stop, and a different chat cannot stop it or reuse the launch ticket. This is not a generic process manager; it does not scan or stop arbitrary processes/listeners. |
| Browser QA | Structural check of an owned preview; separately reviewed optional vision QA where the account/model supports it. | Windows native acceptance launches ordinary source Electron with isolated profile; real WebContentsView serves fixture HTML and emits local viewport/activity evidence. Synthetic providers prove broker wiring and response validation, not the reliability of a live provider. |
| HTTP, port, and output | Owned loopback preview supplies narrowly scoped readiness/viewport status. Fixed terminal actions have bounded results; reviewed tests expose a pass/fail result. | No generic HTTP request tool, raw service log feed, arbitrary network diagnostics, operating-system process/port inventory, or exposure of private response bodies as tool output in these lanes. Backend child output is not a general model-visible log stream. |
| Git | Scoped model tool reports branch/detached HEAD metadata without invoking Git. | It does not expose config, remotes, object contents, or Git mutations to the model. Separate user-facing source-control commands should not be inferred from this tool. |

## Repeat the synthetic acceptance tests

PowerShell, from the PaastaCode source directory. Use an already-verified staged Windows x64 OpenCode binary and a trusted installed Python executable; no downloads are required by the fixtures.

~~~powershell
$engine = (Resolve-Path .\engine-v2\opencode.exe).Path
$env:PAASTA_OPENCODE_V2_LAB_BINARY = $engine
$env:PAASTACODE_V2_LIVE_TEST_BINARY = $engine
$env:PAASTA_TEST_PYTHON = (Get-Command python -CommandType Application).Source

node --test test/opencode-v2-terminal-broker.test.mjs test/opencode-v2-workspace-read.test.mjs test/opencode-v2-workspace-edit.test.mjs test/opencode-v2-workspace-inventory.test.mjs test/opencode-v2-workspace-qa.test.mjs test/opencode-v2-git-metadata.test.mjs test/managed-backend-preview.test.mjs test/managed-project-preview.test.mjs test/qa-managed-project-preview-app.test.mjs
node test/qa-preview-lifecycle-electron.mjs
node test/managed-backend-preview-electron.mjs
~~~

Both native desktop fixtures intentionally suppress raising their own OS window; acceptance checks the actual app renderer and managed Browser child, never the active user's window. The ASGI test uses a stub in a disposable venv, not installation or launch of another project.
