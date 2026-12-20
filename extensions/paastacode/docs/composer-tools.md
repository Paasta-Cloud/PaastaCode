# Chat attachments and built-in tools

- The composer **+** lists only things that can be added to the draft: file/image or a skill/MCP selection.
- Type **@** to search enabled skills and tools with Persian or English labels. Arrow keys move through the results, Enter/Tab insert a single mention without sending, and Escape closes the list. Destination management stays in the Tools and MCP pages, not the composer.
- The metadata-only picker does not start the coding engine. Actual message submission resolves registered workspace names without granting permissions or contacting a server just because a mention was selected.

## Local defaults

Four original, text-only skills are bundled; see [the source references and opt-out behavior](default-skills.md).

| Connection | Official endpoint | Allowed operations |
| --- | --- | --- |
| [VibeFarsi](https://vibefarsi.ir/) | https://vibefarsi.ir/mcp | Public Persian design rules, search on fixed keywords, approved component previews, public theme tokens, predefined page examples |
| [Dicode tools](https://dicode.ir/tools/mcp/) | https://dicode.ir/tools/mcp/rpc/ | Numeric context-capacity and API-cost calculators; not full public catalog parity |

These connections are enabled by default for local workspaces and can be disabled from the MCP settings. Local enumeration shows configured status, not proof of an upstream call. The native engine sees a statically reviewed proxy; network requests happen only when using an allowed tool. No credentials, project files or raw chat prompts are included. A separate custom connector with the same name is preserved. Cloud remains opt-in.

