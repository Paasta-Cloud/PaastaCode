# PaastaCode | پاستاکد

**Powered by OpenCode.** An independent, MIT-licensed fork of [anomalyco/opencode](https://github.com/anomalyco/opencode), developed by Paasta. This is not an official OpenCode product. Upstream history, source and copyright notices are retained.

پاستاکد، فورک متن‌باز OpenCode با رابط فارسی و راست‌چین، اپلیکیشن دسکتاپ بومی **Rust/Rune** و اتصال یکپارچه به حساب، مدل‌ها، ابزارهای ابری و MCPهای پاستاکلود است.

## What's in This Release (`0.2.0-beta.27`)

- **Native Rust/Rune Desktop (`packages/desktop`)**: Replaces the legacy Electron shell with the native Rust/Rune desktop app (`--features paasta-native-brand`), pinned to the **OpenCode `v2.6.6`** core contract, always-on PaastaCode branding, Persian/RTL support, and bundled Vazirmatn font.
- **Unified Model Picker**: Chat & Agent, Image, and Video models in a single responsive tabbed modal with sorting (default, cheapest, most expensive, best value, strongest), provider icons, credit multipliers, and live pricing (per 1M tokens / per image / per second).
- **Live PaastaCloud Panel**: Settings-style RTL panel wired to live `paasta` CLI operations (projects, start/stop/restart, logs, env viewer, scaling, volumes, backups, CDN cache purge, wallet/billing, and AI subscription quota charts).
- **Embedded Browser Engine & Persistent Auth**: Downloads and runs the compatible Chromium/CEF browser engine on demand, uses the system default browser for device sign-in, and persists session state cleanly across restarts.
- **Default MCPs & Built-in Plugins**: Ships with `paasta-cloud`, `vibefarsi`, `dicode`, and `microsoft-learn` MCP servers plus built-in plugins (`paasta-about`, `paasta-cloud`, `paasta-tools`).
- **GUI Settings, Teams & Usage History**: Configure models, provider keys, MCPs, skills, and plugins without raw JSON, plus AI Team Builder and local hourly usage logs.

## Build & Run

### Native Desktop (Rust/Rune)

Requires Rust `1.99.1` (see `packages/desktop/rust-toolchain.toml`):

```sh
cd packages/desktop
OPENCODE_RUNE_VERSION=0.2.0-beta.27 OPENCODE_RUNE_BUILD_CHANNEL=beta \
  cargo build --release --locked -p opencode-desktop --features paasta-native-brand
```

On Linux, install desktop development libraries first (`libasound2-dev libfontconfig1-dev libfreetype6-dev libx11-dev libxkbcommon-dev libxkbcommon-x11-dev libwayland-dev libvulkan-dev pkg-config lld`).

### Local Backend / Web / CLI (`extensions/paastacode`)

Requires Node.js 22+:

```sh
cd extensions/paastacode
npm ci
npm start -- --workspace=/absolute/path/to/your/project
```

The browser interface at [code.paasta.cloud](https://code.paasta.cloud) can pair with a local workspace via `npm start -- --hosted --workspace=/absolute/path/to/your/project`.

See the [Persian guide](extensions/paastacode/README.md), [API contract](extensions/paastacode/API.md), [roadmap](extensions/paastacode/ROADMAP.md), and [licences and attribution](extensions/paastacode/THIRD_PARTY_NOTICES.md).

## Platform & Release Status

- Cross-platform builds are configured in `.github/workflows/paastacode-release.yml` for **Windows (`x64`)**, **Linux (`x64`/`arm64`)**, and **macOS (`x64`/`arm64`)**.
- **Windows `x64`** native build, embedded browser engine, 103 live models, 4/4 default MCPs, and 7/7 core tools have been verified live. Linux and macOS release artifacts are built and verified through GitHub Actions.
- **License:** MIT — Paasta additions are MIT-licensed; the original OpenCode MIT licence, upstream credits, and third-party notices are preserved. The bundled open-source Vazirmatn font is licensed under SIL OFL.

---

## Original upstream README

<p align="center">
  <a href="https://opencode.ai">
    <picture>
      <source srcset="packages/console/app/src/asset/logo-ornate-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset="packages/console/app/src/asset/logo-ornate-light.svg" media="(prefers-color-scheme: light)">
      <img src="packages/console/app/src/asset/logo-ornate-light.svg" alt="OpenCode logo">
    </picture>
  </a>
</p>
<p align="center">The open source AI coding agent.</p>
<p align="center">
  <a href="https://opencode.ai/discord"><img alt="Discord" src="https://img.shields.io/discord/1391832426048651334?style=flat-square&label=discord" /></a>
  <a href="https://www.npmjs.com/package/@opencode/cli"><img alt="npm" src="https://img.shields.io/npm/v/@opencode/cli?style=flat-square" /></a>
  <a href="https://github.com/anomalyco/opencode/actions/workflows/publish.yml"><img alt="Build status" src="https://img.shields.io/github/actions/workflow/status/anomalyco/opencode/publish.yml?style=flat-square&branch=dev" /></a>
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

[![OpenCode Terminal UI](packages/web/src/assets/lander/screenshot.png)](https://opencode.ai)

---

### Installation

```bash
# YOLO
curl -fsSL https://opencode.ai/install | bash

# Package managers
npm i -g @opencode/cli@latest      # or bun/pnpm/yarn
scoop install opencode             # Windows
choco install opencode             # Windows
brew install anomalyco/tap/opencode # macOS and Linux (recommended, always up to date)
brew install opencode              # macOS and Linux (official brew formula, updated less)
sudo pacman -S opencode            # Arch Linux (Stable)
paru -S opencode-bin               # Arch Linux (Latest from AUR)
mise use -g opencode               # Any OS
nix run nixpkgs#opencode           # or github:anomalyco/opencode for latest dev branch
```

> [!TIP]
> Remove versions older than 0.1.x before installing.

### Desktop App (BETA)

OpenCode is also available as a desktop application. Download directly from the [releases page](https://github.com/anomalyco/opencode/releases) or [opencode.ai/download](https://opencode.ai/download).

| Platform              | Download                           |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `opencode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `opencode-desktop-mac-x64.dmg`     |
| Windows               | `opencode-desktop-windows-x64.exe` |
| Linux                 | `.deb`, `.rpm`, or `.AppImage`     |

```bash
# macOS (Homebrew)
brew install --cask opencode-desktop
# Windows (Scoop)
scoop bucket add extras; scoop install extras/opencode-desktop
```

#### Installation Directory

The install script respects the following priority order for the installation path:

1. `$OPENCODE_INSTALL_DIR` - Custom installation directory
2. `$XDG_BIN_DIR` - XDG Base Directory Specification compliant path
3. `$HOME/bin` - Standard user binary directory (if it exists or can be created)
4. `$HOME/.opencode/bin` - Default fallback

```bash
# Examples
OPENCODE_INSTALL_DIR=/usr/local/bin curl -fsSL https://opencode.ai/install | bash
XDG_BIN_DIR=$HOME/.local/bin curl -fsSL https://opencode.ai/install | bash
```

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
