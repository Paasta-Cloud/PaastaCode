# PaastaCode Rune desktop migration

The existing Windows launcher and the active Electron checkout remain the default. The paired OpenCode 2.6.4 CLI executable is not the native Rune desktop. The pinned upstream [2.6.4 release](https://github.com/anomalyco/opencode/releases/tag/v2.6.4) contains a separate Rust Cargo workspace in packages/desktop; the [Rune release architecture](https://opencode.ai/changelog/v2.6.0) describes the native and WebGPU hosts. The upstream archive pins Rust 1.99.1, Rune 0762f0724dee1661040455f44d7d7178e71410d8 and Psychoscript 8e22e3f360341c831c7483b6fa3589da310fd180.

## First shared Rune slice

In an independently staged and verified upstream workspace, copy native/rune-migration/plugins/paasta-about/ into packages/desktop/plugins/paasta-about/. This project-owned Command/Toast plugin uses the official built-in plugin API and en/fa resources, with no executable, network, key, storage, filesystem, or automation permissions. It works through the shared contract rather than Windows APIs. The staging command is /paasta-about. Run node native/rune-migration/plugin.test.mjs to verify registration and translations through a fake host. The fixture is not a GUI smoke or a Rust build. Verify the plugin with the upstream TypeScript and architecture gates and a real isolated candidate on each host before trusting package behavior.

The Windows-only native shell experiment, if present under native/windows-shell-prototype, is a stand-alone Win32 check only. It never uses Rune, a server, any project files, or an active window, and is not the migration or a product binary.

## Preserving projects and data

Stage a fresh version-specific candidate state directory; do not make a Rune app point directly at an existing PaastaCode/Electron profile. Keep original project directories in place and use either read-only references or authorized copies of individual projects for candidate QA. Compare the candidate and original project lists, anchors and session mappings before allowing write access. Back up the legacy engine SQLite logically with WAL rather than copying the main DB file; existing PaastaCode V2 history/profile migration is not itself proof that Rune client preferences or native UI can resume a legacy workflow. Migrate recent workspaces, pins, preferences and histories using a versioned manifest and explicitly verified mappings. Fail if a file changes after staging; never silently replace the original. Do not copy tokens or platform-bound encryption material between systems; sign in in each isolated candidate through supported account flows.

## Required parity gates

| Surface | Evidence today / missing |
| --- | --- |
| Host build | Verify actual Rune window and build output separately on Windows, Linux and macOS. A Windows fixture does not establish parity on other hosts. |
| Account and cloud | Paasta sign-in, scope renew/retry, subscription and wallet isolation, deep link handoff, PaastaCloud navigation and reviewed deployments must each be ported and tested. |
| Projects/history | Verify migration counts and actual reopening, pins, drafts, bookmarks and restore per OS; original data and projects remain intact. |
| Chat, models and tools | Test model/reasoning/credit picker, stream/recovery, cancellation, attachments, cards, scoped approval exactness and model-side tool receipts with PaastaCode's existing broker. Do not enable a second execution pipeline merely because upstream Rune ships similar surfaces. |
| Desktop workflow | Verify editor/tree/changes, owned terminal and browser preview, stop/restart, QA evidence, skills and MCP UI. Keep approval and account/project boundaries enforced by the broker. |
| Visual and international | Match PaastaCode light/dark, Persian RTL and English LTR, IME, fonts, keyboard, reduced motion, narrow windows and the original component hierarchy. Upstream Persian catalogue existence is not PaastaCode visual parity. |
| Packaging | Only switch default when candidate passes install, updates, rollback, profile separation and diagnostics on x64/arm64 targets we explicitly claim. Test Windows installer pair, signed/notarized macOS packaging, and Linux-native dependencies and window systems separately. |

## Windows: reproduce the successful Ghostty/Zig build

For the isolated Windows x64 stage, use the existing verified MSVC tools, Windows SDK
10.0.26100.0, Ghostty source, and the same Cargo caches. The public
[Zig release index](https://ziglang.org/download/index.json) and pinned OpenCode
terminal build support agree on the 0.17.0 Windows x64 archive (100268137 bytes,
SHA-256 b5663f69581dcf391293fbf16c06cb80d81d806545ce618b4d0bab7f0eb8c428).
Verify the complete archive before extraction; do not install it or set a system PATH.
The Ghostty source pinned by OpenCode is 83fb95624b0439ee660c2679b43b38c8b63769cd,
archive SHA-256 ed57ae9b95581c88f2614e976c1d3f146c02d443a3c26139200eb9de6e645eb4.

1. Zig 0.17 native MSVC discovery does not use INCLUDE/LIB alone. Use a staged
   VS140COMNTOOLS layout: point one process's VS140COMNTOOLS to
   stage/vs140-layout/Common7/Tools; under stage/vs140-layout/VC put directory
   links named include and lib/amd64 pointing only to the verified portable MSVC
   include and lib/x64 directories. Set ZIG and ZIG_LIB_DIR to the verified
   Zig executable and its lib directory. Leave ZIG_LIBC unset for the smoke,
   compile a tiny C program with stdlib.h using zig cc -target
   x86_64-windows-msvc, and require a successful execution. Explicit ZIG_LIBC
   can fix regular Zig code but does not by itself establish the separate Ghostty
   translate-c worker can discover the SDK. No Visual Studio registry change is needed.
2. Zig --system takes a root of unpacked hash directories, not a regular cache
   containing p/*.tar.gz. In a new stage-local directory, safely unpack the seven
   verified cache archives under their own package IDs. Before reuse, run verified
   Zig fetch on each local directory and require its reported package identifier to
   match the archive basename/pinned ID; reject unexpected entry types or paths. Set
   GHOSTTY_ZIG_SYSTEM_DIR to that directory so no package fetch occurs. Set
   GHOSTTY_SOURCE_DIR to the verified Ghostty tree and GHOSTTY_VT_CACHE_DIR to the
   stage-owned cache. Do not copy unverified static libraries.
3. Reuse the stage's cargo-home and target-win64. The successful resume was a locked,
   offline build (dev-fast, x86_64-pc-windows-msvc, jobs=2, opencode-desktop,
   no default features, features knobs,embed-plugins). The final run took 143852 ms
   after prior cache preparation; this is not a clean build or runtime benchmark.
   Confirm the actual binary, its provenance/hash and a fresh isolated GUI smoke.

One development candidate built with these settings and rendered Home headlessly.
This is not a signed build, installer, production switch, or proof of all workflows.
