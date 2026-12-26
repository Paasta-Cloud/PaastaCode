# PaastaCode 0.3.2-beta.1

- Added the branded **PaastaCode desktop shell** around the OpenCode v2.6.7 Rune workbench:
  - Centered animated **PaastaCode SVG splash screen** with smooth draw animation and reduced-motion support.
  - Collapsible **RTL-aware sidebar** (right-side in Persian, left-side in English) with compact icon-rail collapse and mobile-responsive header bar.
  - **Persian (`fa`, RTL) default** synced into the Rune workspace (`?language=fa`) with an instant `FA` / `EN` toggle persisted locally.
  - Live **credit & wallet progress bar** showing remaining weekly credits, color-coded quota health, reset tooltip, and quick subscription/PAYG management.
  - Built-in **PaastaCloud Hub** (`پاستاکلود`) showing account state, wallet balance, quota bar, live authorized model catalog with search and credit weights, and quick actions.
  - Built-in **Teams & Team Builder** (`تیم‌ها`) panel inspired by the `@Leader` collaboration layout with local team creation, model/effort selector, and one-click brief copy to workspace.
  - First-run **onboarding welcome state** and dark window background matching the shell to eliminate white startup flashes.
- Served `Vazirmatn.woff2` and `brand.png` directly in the desktop shell static asset allowlist under the existing strict CSP.
- Preserved all existing OpenCode v2.6.7 engine features, PaastaCloud auth/billing, Android pairing, OpenTunnel, and auto-update flows.

This is an unsigned desktop prerelease.
