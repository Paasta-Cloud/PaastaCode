# PaastaCode → Rune: project references only

This reversible export does not copy a project, access repository contents, create sessions, or migrate credentials. It reads only PaastaCode desktop's workspace.json preference file. Electron's desktop/startup-workspace.cjs defines workspace (the selected path) and recent (first 12 unique folders), and excludes its cloud-client scratch workspace. Server state, connections, provider tokens, chat histories, and unrelated preference keys are not inputs.

Usage (Node 22 or newer):

  node export-paasta-projects.mjs --out ABSOLUTE/paastacode-projects.json

The output path must be in an existing dedicated non-profile directory, and must not already exist. On Windows the default source is under APPDATA/PaastaCode; macOS uses the user's Library/Application Support/PaastaCode and Linux uses XDG_CONFIG_HOME (or .config)/PaastaCode. To work from a private copy, specify an absolute --preferences .../workspace.json path.

For migration onto another operating system, use explicit --source-platform and --target-platform (win32, darwin, linux) options and give each known directory prefix using --map FROM TO. A longer matching prefix wins; if two different sources would land on the same target, the second is marked mapping-conflict rather than silently merged. A foreign path with no map stays in the list as path-map-required. Use mappings only after copying or otherwise making your project folders available yourself; this tool does not copy or mount folders. Same-platform references are not guaranteed to exist; unchecked-local-path means the exporter did not touch or scan that path. The manifest contains private path strings, so keep it out of version control and public sharing.

## Opening the candidate

The neutral version-1 JSON is not a Rune native profile or database and should not be placed in one. In the verified Rune 2.6.4 sources, apps/desktop/src/workspace/system/deep_links/{mod,parse}.rs advertise a local open-project?directory= link (stable: opencode://, dev: opencode-rune://), asking for confirmation before every project. crates/opencode-kit/src/client.rs open_project resolves the location on its server and refreshes the project list. Neither is a bulk manifest importer. Once the intended isolated candidate is running, review each target path and use its Open Folder flow, or use makeRuneProjectLink to obtain one reviewable confirmation link; confirm its URI handler belongs to the intended candidate before using it. The exporter never launches anything and never modifies active Rune or OpenCode data.

## Verification

Run node --test projects.test.mjs in this folder. Tests check Windows order and the exclusion of other keys, cross-platform path maps (including Linux/macOS), malformed/network paths and folder-link shape, and exclusive disk output against disposable synthetic data. Cross-platform path logic is tested under Node; this is not a native macOS/Linux application launch or production-profile compatibility test.


For the Windows integration fixture with the pinned 2.6.4 engine (no generated build and no native desktop launch):

  node smoke-project-reference.mjs --git ABSOLUTE/PATH/TO/git.exe

The smoke checks the bundled digest, then creates a temporary Git repository, source preferences and copy-only manifest. It emulates only Rune's documented post-confirmation GET location and GET project requests against a new authenticated IPv4 loopback server whose data and config are isolated. One fresh project must appear in that project list, repeat-open must preserve the project ID, and the session list must stay empty. The fixture's source registry bytes, Git HEAD/clean state and source marker must remain unchanged. The test shuts down its own child and removes only its disposable fixture, not any existing profile or project. The upstream desktop UI and registration of any real project remain outside this smoke.
