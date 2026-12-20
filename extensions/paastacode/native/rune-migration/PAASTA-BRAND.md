# PaastaCode branding on the stock Rune shell

The active PaastaCode app and the upstream Rune navigation are unchanged. This
local native candidate adds an opt-in product identity, selected by building
with feature paasta-native-brand and launching with --paasta-brand. The patch
keeps the existing Home, editor, sessions, menus and appearance controls; the
previous workspace dialog prototype is not a new default screen.

- apply-paasta-brand.mjs applies to a dedicated paasta-rune-branded-* OpenCode
  checkout only. It adds the product name for selected welcome and connection
  states, a native splash wordmark, and the chat/connection watermark. A failed
  configured server still reports the actual failure. About and upstream
  attribution are not rewritten.
- Exact PaastaCode web/fonts/Vazirmatn.woff2 is digest-verified and bundled
  with licenses/Vazirmatn-OFL.txt. Rune's native WOFF2 decoder is explicitly
  enabled; no system-font installation, TTF conversion or network font call.
  Persian uses Vazirmatn as its default in the branded profile unless a font
  override is selected, preserving Latin and monospace fallback.
- apply-paasta-brand-icon.mjs separately applies the existing PaastaCode
  desktop/icon.ico (Windows executable/window resource) and desktop/icon.png
  (native pixels in the splash, connection and draft watermark) to this
  dedicated branded candidate only. Both inputs are verified by SHA-256.
  The product icon is not inferred from other asset paths or recreated.
- macOS bundle icon, Linux launcher icon, and installation/signing still
  require platform-specific packaging and verification. The local Windows
  development binary is not a release or an upgrade to the installed app.

Use a separate target directory for each candidate and do not replace the live
preview executable. Portable Windows toolchain and offline Zig prerequisites
are documented in docs/operations/rune-desktop-migration.md.
