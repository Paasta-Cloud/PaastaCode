# Windows Rune candidate build cache and timing

Use the paired `cargo-home` and `target-win64` directories in the **same staged checkout**. A new stage, target triple, compiler, profile, feature list, Rust flags or build-script input can cause Cargo to rebuild; keep those constant when comparing. There is no prerequisite cache cleanup. This runner does not clear or download a new cache, use sccache by default, or modify the installed app.

Future build (run only after confirming any direct Cargo build against this target has finished):

~~~powershell
node native/rune-migration/windows-cargo-cache.mjs --build "<absolute existing isolated Rune stage>" --offline
~~~

Defaults match the existing local Windows candidate profile: stable x64 MSVC, `dev-fast`, `knobs,embed-plugins`, two jobs, portable MSVC in the stage and Windows SDK 10.0.26100.0. `--offline` keeps dependency resolution offline and fails if a dependency is missing. Removing it allows Cargo's usual dependency resolution. No production installation or package release is performed.

Parse an already captured Cargo JSON stream without running Cargo:

~~~powershell
node native/rune-migration/windows-cargo-cache.mjs --parse-json "<absolute JSON-lines log>" --elapsed-ms 12345
~~~

Omit `--elapsed-ms` if the original build wall time wasn't measured. The report never substitutes the parser's runtime for build time. It includes sanitized aggregate counts only. **Fresh / rebuilt counts are artifact messages** (not unique crates, durations, or dependency-cache hit times). `freshPercent` excludes events whose `fresh` flag was unknown; it is null if there are no known events. `stageCacheReused` means the same cache directories were selected, not that any particular crate was fresh. Compare complete builds for cold/warm timing claims. A `build-finished` success and a zero Cargo exit are required for an actual successful run. Cargo's raw HTML timeline stays within its private stage and is unsuitable to publish without review. The in-stage runner claim serializes only runs made through this script; don't start it independently during a direct Cargo build.
