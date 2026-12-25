<p align="center"><img src="extensions/paastacode/web/brand.png" width="96" alt="PaastaCode" /></p>

# PaastaCode | پاستاکد

**Powered by OpenCode.** PaastaCode is an independent MIT-licensed fork of [OpenCode](https://github.com/anomalyco/opencode), developed by Paasta. Upstream history, copyright and third-party notices are retained.

[راهنمای فارسی](README.fa.md) · [Downloads](https://github.com/Paasta-Cloud/PaastaCode/releases) · [Client guide](extensions/paastacode/README.md)

## OpenCode 2.6.7 upgrade

The 0.3.1-beta.1 candidate uses the pinned OpenCode 2.6.7 engine and the Rune interface built from the same upstream version, with PaastaCode branding. The Paasta account broker retains subscription sign-in, model access, task budgets, permissions and existing workspace history.

The release keeps the existing desktop installer and automatic update path. Windows x64, Linux x64/arm64 and macOS x64/arm64 packages, portable CLI bundles and platform-specific VSIX files are built by [the package workflow](.github/workflows/paastacode-release.yml). Public publication is gated on package and installed-client acceptance.

The native-only Rust/Rune prototype remains available on [native-prototype](https://github.com/Paasta-Cloud/PaastaCode/tree/native-prototype) for a separate migration. See [the migration review](extensions/paastacode/docs/operations/pr47-prototype.md). The earlier Android web wrapper is outside this release.

## Build and run

Install the pinned Bun runtime, Node.js 22+, Rust 1.99.1, the WebAssembly target and matching wasm-bindgen CLI. See [the UI build instructions](extensions/paastacode/README.md#ساخت-رابط-جدید-از-سورس) for platform prerequisites.

```sh
cd extensions/paastacode
npm ci
npm run build:ui
npm test
npm start -- --workspace=/absolute/path/to/project
```

The extension version is 0.3.0. Packaging requires the verified branded Rune bundle; the old engine is a development-only migration fixture.

<details>
<summary>Original upstream README and project links</summary>

# PaastaCode | پاستاکد

**Powered by OpenCode.** An independent, MIT-licensed fork of [anomalyco/opencode](https://github.com/anomalyco/opencode), developed by Paasta. This is not an official OpenCode product. Upstream history, source and copyright notices are retained.

پاستاکد، فورک متن‌باز OpenCode با رابط فارسی و راست‌چین و اتصال به حساب و مدل‌های پاستا است.

The runnable Paasta client is in [`extensions/paastacode`](extensions/paastacode). It provides the OpenCode 2.6.7 Rune workbench, an Electron desktop shell, a shared CLI and a VS Code adapter. The engine is pinned to `@opencode/cli@2.6.7`; the Rune bundle is built from this fork with PaastaCode branding. Paasta account, subscription and billing remain owned by the client. Models listed on [OpenCode Go](https://opencode.ai/go) receive display priority only when available with tool support in Paasta's live catalogue. Prices and billing remain Paasta's.

```sh
git clone https://github.com/Paasta-Cloud/PaastaCode.git
cd PaastaCode/extensions/paastacode
npm ci
npm run desktop -- --workspace=/absolute/path/to/your/project
```

Node.js 22+ is required. Install from the client directory; the root Bun workspace is the retained upstream source and is not needed to run this client. See the [Persian setup guide](extensions/paastacode/README.md), [API contract](extensions/paastacode/API.md), [roadmap](extensions/paastacode/ROADMAP.md), and [licences and attribution](extensions/paastacode/THIRD_PARTY_NOTICES.md).

**Development beta candidate:** the browser interface at [code.paasta.cloud](https://code.paasta.cloud) pairs with an explicitly enabled local workspace. Run `npm start -- --hosted --workspace=/absolute/path/to/your/project` from the client directory and keep the terminal open. Fully hosted execution, signed releases and complete native package acceptance remain roadmap gates. Paasta's account backend has passed isolated live device login, model access, encrypted conversation save/readback and revocation; paid-inference and end-user acceptance remain. Paasta's hosted account/billing service is external to this repository. The open-source Vazirmatn font is bundled under the SIL Open Font License.

Paasta additions are MIT-licensed. The original OpenCode MIT licence is preserved below and in the repository root; third-party assets and trademarks retain their own terms.

---

## Original upstream README

<p align="center">
  <a href="https://opencode.ai">
    <picture>
      <source srcset=".github/assets/logo-ornate-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset=".github/assets/logo-ornate-light.svg" media="(prefers-color-scheme: light)">
      <img src=".github/assets/logo-ornate-light.svg" alt="OpenCode logo">
    </picture>
  </a>
</p>
<p align="center">The open source AI coding agent.</p>
<p align="center">
  <a href="https://opencode.ai/discord"><img alt="Discord" src="https://img.shields.io/discord/1391832426048651334?style=flat-square&label=discord" /></a>
  <a href="https://www.npmjs.com/package/@opencode/cli"><img alt="npm" src="https://img.shields.io/npm/v/@opencode/cli?style=flat-square" /></a>
  <a href="https://github.com/anomalyco/opencode/actions/workflows/release.yml"><img alt="Build status" src="https://img.shields.io/github/actions/workflow/status/anomalyco/opencode/release.yml?style=flat-square&branch=dev" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.zht.md">繁體中文</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.it.md">Italiano</a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.pl.md">Polski</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.bs.md">Bosanski</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.no.md">Norsk</a> |
  <a href="README.br.md">Português (Brasil)</a> |
  <a href="README.th.md">ไทย</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.uk.md">Українська</a> |
  <a href="README.bn.md">বাংলা</a> |
  <a href="README.gr.md">Ελληνικά</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

[![OpenCode Terminal UI](services/site/public/v1/docs/assets/lander/screenshot.png)](https://opencode.ai)

---

### Installation

```bash
# YOLO
curl -fsSL https://opencode.ai/v2/install | bash

# Package managers
npm i -g @opencode/cli@latest      # or bun/pnpm/yarn
brew install anomalyco/tap/opencode-v2 # macOS and Linux (recommended, always up to date)
brew install opencode              # macOS and Linux (official brew formula, updated less)
sudo pacman -S opencode            # Arch Linux (Stable)
paru -S opencode-beta              # Arch Linux (Latest from AUR)
mise use -g opencode               # Any OS
nix run github:anomalyco/opencode  # Nix
```

> [!TIP]
> Remove versions older than 0.1.x before installing.

### Desktop App (BETA)

OpenCode is also available as a desktop application. Download it from [opencode.ai/download](https://opencode.ai/download).

| Platform              | Download                           |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `opencode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `opencode-desktop-mac-x64.dmg`     |
| Windows               | `opencode-desktop-win-x64.exe`     |
| Linux                 | `.deb`, `.rpm`, or `.AppImage`     |

```bash
# macOS (Homebrew)
brew install --cask opencode-desktop
```

To build OpenCode (Rune) from source or try `dev` desktop builds, see [`packages/desktop`](./packages/desktop).

#### Installation Directory

The install script installs OpenCode to `$HOME/.opencode/bin`.

### Agents

OpenCode includes two built-in agents you can switch between with the `Tab` key.

- **build** - Default, full-access agent for development work
- **plan** - Read-only agent for analysis and code exploration
  - Denies file edits by default
  - Asks permission before running bash commands
  - Ideal for exploring unfamiliar codebases or planning changes

Also included is a **general** subagent for complex searches and multistep tasks.
This is used internally and can be invoked using `@general` in messages.

Learn more about [agents](https://opencode.ai/docs/agents).

### Documentation

For more info on how to configure OpenCode, [**head over to our docs**](https://opencode.ai/docs).

### Contributing

If you're interested in contributing to OpenCode, please read our [contributing docs](./CONTRIBUTING.md) before submitting a pull request.

### Building on OpenCode

If you are working on a project that's related to OpenCode and is using "opencode" as part of its name, for example "opencode-dashboard" or "opencode-mobile", please add a note to your README to clarify that it is not built by the OpenCode team and is not affiliated with us in any way.

---

**Join our community** [Discord](https://discord.gg/opencode) | [X.com](https://x.com/opencode)

</details>
