# Chat terminal output

The scoped, already-approved OpenCode shell transcript is polled through the existing conversation API. This is separate from the desktop workspace PTY. Running output comes from native metadata; the terminal view shows printable text and recognizes SGR styling, not interactive control or hyperlink sequences. Copy explicitly uses the received output, with ANSI styling removed. The browser does not automatically resubmit a shell command.

The quiet label is a renderer observation after roughly 6.5 seconds of unchanged output. It does not imply the process is idle or hung and never stops it. The pinned native shell has a **wall-clock** cap (120 s by default, overridable for a request); the UI shows the actual numeric cap only if the runtime's structured tool suffix establishes a timeout.

`node --test test/chat-terminal-report.test.mjs` covers the native timeout contract. `node test/chat-terminal-live-browser.mjs` proves that output is visible before completion, no output-age message implies failure, selection/scroll remain stable during live updates, and links to a subsequent read-only result appear only within the same turn if a result was observed. Browser screenshots are written to .artifacts/chat-terminal-running.png and .artifacts/chat-terminal-timeout.png. Tests use synthetic tasks only.
