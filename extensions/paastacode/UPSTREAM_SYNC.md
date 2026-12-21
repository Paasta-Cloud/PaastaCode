# Upstream synchronization

## 2026-12-20 — OpenCode 2.6.6

- Stable upstream tag: `v2.6.6`, commit `bd15a6c20e7fc1af357e209f5627f184e644c40c`.
- Executable: `@opencode/cli@2.6.6`. The `opencode-v1` development alias is retained only for real 1.19 history-upgrade acceptance and is excluded from distributed packages.
- Rune is the main workbench, with Persian as the initial locale, Paasta's account/subscription shell, account-bound loopback capabilities and Paasta task-budget admission for native prompts. CLI and VS Code use the v2 compatibility boundary.
- Native durable instruction entries keep project knowledge current at the next request without restarting the server. Legacy history, permissions, streaming shell output, MCP OAuth, managed skills and PDF attachments use v2 APIs.
- `npm run build:ui` sets `PAASTACODE_BRAND=1` for the Rune new-session, connect and about wordmarks and the Paasta provider mark. Packaging requires a matching branded `engine-ui` bundle and verifies its WebAssembly digest; the official engine bundle is only a development fallback before a source UI build.
- Local validation: root `bun run check` (35 successful tasks); client suite (107 passed, 2 Unix signal tests skipped on Windows); real 1.19-to-2.6.6 history upgrade and restart; real model protocol/tool approval, task budgets, shell streaming, PDF catalogue refresh, plan/build handoff, MCP discovery/OAuth, and managed project instructions. Browser acceptance covered account controls and the upstream Rune desktop/mobile workbench, native budget admission and account-capability revocation.
- Branded Rune source build completed (fast release, 45,855,592-byte main WebAssembly module, within its 50 MiB budget). The browser-specific static wordmark, native wordmark, About page, window title, favicon and PWA identity retain PaastaCode branding. Native guardrails passed 14/14. Upstream shell tests passed 107 with 25 platform skips; CLI upgrade tests passed 11/11 using one test at a time and a 90-second limit after overloaded parallel runs timed out. All 19 existing browser acceptance scripts passed; the real Rune desktop/mobile acceptance also passed against the packaged client. Installed portable smoke passed with bundled Node, OpenCode 2.6.6, browser MCP, protected APIs and the local Persian font. No release has been published.


## 2026-10-15

- Paasta base: `7b960c1`.
- OpenCode dev: `654b79b27e79da735d6b07d766c8d7431a71d1b7` (132 upstream commits).
- Integrated with a merge commit, retaining both histories and all Paasta commits.
- The merge leaves `extensions/paastacode` and every `paastacode-*` release workflow unchanged. Paasta branding, authentication, billing, session persistence, native VS Code UI and package assembly remain owned by this client.
- Upstream publish/deploy workflows retain their `anomalyco/opencode` repository guards. Fork checks use GitHub-hosted runners rather than upstream-only Blacksmith runners.
- Local client validation: syntax checks and all 77 tests passed, including real pinned-engine permissions, command streaming, PDF catalogue refresh, workflow handoff and session persistence.
- Full upstream lint/type checks and Linux/Windows tests run in the pull request. Native packages still require the existing release and installed-extension acceptance gates before promotion.
- Compatibility fixes found during acceptance activate the transcript CSS font before rich history, resolve Storybook dependencies from the application's installed public package entry, and retain the inferred Solid owner type instead of an unnecessary assertion.
- A Corvu drawer patch cancels stale opening work and completes closing when no transform transition exists. Rapid dismissal previously left the mobile model picker open and focus trapped; browser regressions retain the existing focus assertions and cover dismissal before the opening paint.
- Core integration tests start real Git/npm/PowerShell processes and exceeded Bun's five-second default on hosted runners on both operating systems. The test launcher uses a bounded 30-second default; explicit test/caller timeouts and every assertion remain intact. See [Bun's timeout reference](https://bun.com/docs/test/runtime-behavior#global-timeout).
- Windows core files use Bun's test isolation so native process handles do not accumulate across thousands of integration cases. Real CLI cold-start, Git packing, MCP startup and PowerShell oracle tests retain their assertions with bounded platform-specific budgets.

### Runtime compatibility boundary

The source tree tracks OpenCode's 2.x development line. PaastaCode currently ships the separately pinned `opencode-ai@1.19.0` engine, which is the latest stable upstream GitHub release at this checkpoint. This merge does **not** claim that the shipped engine runs 2.x fixes. The new `@opencode/cli` package, API, configuration and storage changes require a separate migration with real engine and persisted-session upgrade acceptance before changing that dependency. Do not replace the pin with a moving development version.

The independent draft `mcp-skills-browser` feature branch is outside this merge; its unpublished functionality is neither removed nor automatically released.
