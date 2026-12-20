# Roll back AURA locally

- Allow the running project to reach idle. Do not interrupt an active model response or user work merely to switch profiles.
- To turn off only canary behavior, open a Command Prompt, set `PAASTACODE_AURA=off`, then launch `PaastaCode.cmd` from that prompt. The launcher respects the value rather than overriding it. The launcher can start a fresh workspace broker once the old broker is idle; the old release remains blocked from stopping busy sessions.
- To revert this source migration entirely, apply the prior revision or the pre-change snapshots, keeping original conversation and workspace state. Do not delete the user's working tree, credentials, or runtime data. The versioned AURA metadata can remain on disk without affecting legacy behavior.
- Resume only on a verified UI state or explicit user instruction. An ambiguous model submission is not evidence that a command did or did not run. Review original activity or test evidence before retrying.


## Local runtime revision handoff

The desktop and CLI compare the workspace broker's authenticated runtime revision with the current source, not only the package version. An idle verified previous broker is replaced at startup. When idle status is not confirmed, desktop shows an upgrade button rather than allowing a forced stop as part of the update. That button protects unsent chat/file drafts, the desktop terminal/editor and an in-progress account sign-in. It checks the same folder and opens the new broker only after its private workspace lock is available. It does not replay a prompt or touch project files.

New daemon revisions require an unguessable short-lived loopback update lease, fence other broker writes, and check again for native session activity, pending permission/questions, compaction, team activity and existing writes just before shutdown. Unknown/malformed status fails closed. Native direct CLI sessions are not fenceable by the broker; if a daemon issued an attach grant to the native CLI, finish the CLI work and explicitly stop that execution before updating. An older daemon can only enforce the safety checks provided by its own authenticated update-prepare protocol; shutting down by PID is not used.

Regression commands: `node --test --test-name-pattern "update handoff" test/server.test.mjs`, `node test/stale-runtime-browser.mjs`, `node test/stale-runtime-desktop.mjs` (Windows native Electron). Fixtures use separate state and projects.
