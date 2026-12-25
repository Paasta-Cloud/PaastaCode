// Android release smoke fixture. It runs the desktop LAN gateway without accessing a Paasta account.
import { createServer } from "node:http";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { pairingNetworks, startMobilePairing } from "../src/mobile-pairing.mjs";

const [linkFile, receiptFile] = process.argv.slice(2);
if (!linkFile || !receiptFile) throw new Error("Provide fixture link and receipt paths.");
const network = pairingNetworks()[0];
if (!network) throw new Error("The emulator host needs a private IPv4 interface.");
const project = { id: "global", worktree: process.cwd(), sandbox: "git", time: { created: 1, updated: 1 } };
const location = { directory: project.worktree };
const model = {
  id: "paasta/fixture", providerID: "paasta", modelID: "fixture", name: "Paasta fixture model",
  status: "active", enabled: true, capabilities: {}, variants: [], cost: [], limit: { context: 16384, output: 4096 },
};
const engine = createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  if (pathname === "/api/event") {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write("data: {\"type\":\"server.connected\",\"properties\":{}}\n\n");
    return;
  }
  response.setHeader("content-type", "application/json");
  const values = {
    "/api/info": { version: "2.6.7", pid: process.pid },
    "/api/location": location,
    "/api/model": { location, data: [model] },
    "/api/model/default": { location, data: model },
    "/api/project": [project],
    "/api/session": [],
    "/api/session/active": { sessions: [] },
  };
  if (pathname === "/api/info") void writeFile(receiptFile, "paired\n");
  response.end(JSON.stringify(values[pathname] ?? { location, data: [] }));
});
engine.listen(0, "127.0.0.1");
await once(engine, "listening");
const runtime = { url: "http://127.0.0.1:" + engine.address().port, password: "ci-fixture" };
const pairing = await startMobilePairing({ network, runtime, valid: () => true });
const url = new URL(pairing.link);
const intent = new URL("opencode://pair");
intent.searchParams.set("url", url.origin);
intent.searchParams.set("code", url.pathname.split("/").at(-1));
await writeFile(linkFile, intent.href, { mode: 0o600 });
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
  pairing.close();
  engine.close();
  engine.closeAllConnections();
});
