# PaastaCode native workspace surface

A first PaastaCode product screen using the OpenCode Rune 2.6.4 plugin contract,
not a web page or title-only rebrand. Launch it through the **PaastaCode** titlebar
item or **/paasta-workspace**. The Home, Workspace, and Settings views share
navigation. Saving the workspace card updates a namespaced native profile entry;
it does not read or rename a project folder. Appearance controls change the Rust
host's native color scheme for that profile. English and Persian resources are
provided; text follows the host's reading direction.

The existing Electron app and the upstream shell are not replaced by this plugin.
Workspace folder selection, project roster migration, file/editor/browser/terminal,
model and chat, billing and account flows are not part of this surface.

## Isolated Windows acceptance

Build the pinned native candidate first. This fixture loads the reviewed local
plugin using the upstream developer plugin directory flag, unique disposable
profiles and offscreen synthetic screen input. It never uses the real desktop
profile, production project, provider or sign-in. The existing candidate binary
does not embed this added plugin yet.

~~~powershell
node --test native/rune-migration/paasta-workspace-plugin.test.mjs
node native/rune-migration/smoke-paasta-workspace-native.mjs "<absolute candidate exe>" "<verified sha256>" "<new absolute screenshot directory>"
~~~
