# Built-in public MCPs (local PaastaCode)

VibeFarsi and Dicode appear enabled in new local workspaces. The MCP settings toggle disables a connector for that account and workspace. An existing manually configured connector with the same name is preserved.

- [VibeFarsi](https://vibefarsi.ir/) uses https://vibefarsi.ir/mcp. Supports public RTL design rules, fixed Persian/English registry keywords, supported public component IDs, preset CSS themes, and preset page examples. The page example goal is an enum, not a private brief. Component and theme calls return source previews only; they do not install dependencies or write files.
- [Dicode](https://dicode.ir/tools/mcp/) uses https://dicode.ir/tools/mcp/rpc/. Only the numeric context-window and API-cost calculators are enabled. These calculate from supplied rates, not live tariff or actual debit. The remainder of the public registry is not enabled by this default.

The local adapters expose static metadata without contacting the public endpoint until a permitted tool runs. The calls use fixed HTTPS destinations and omit authorization, cookies, user files, prompts, and private project data. The adapter does not forward upstream instructions, resources, or prompt templates; allowed tool text is labeled external reference data. Do not treat source previews as permission to install or run code. Each public call still follows the normal PaastaCode tool-approval mode. Cloud workspaces do not inherit these local defaults.

