// Explicit internet acceptance test. It provisions an isolated relay against fixture data only.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { create, OpenTunnelStorage } from "@opentunnel/client";
import { mobileRelayConfig, openMobileTunnel } from "../src/mobile-tunnel.mjs";
import { startMobilePairing } from "../src/mobile-pairing.mjs";

const stateDirectory = await mkdtemp(join(tmpdir(), "paasta-remote-smoke-"));
const profile = "paasta-remote-smoke";
const engine = createServer((request, response) => {
  assert.equal(request.headers.authorization, "Basic " + Buffer.from("opencode:synthetic").toString("base64"));
  response.setHeader("Content-Type","application/json");
  if (request.url === "/api/model") {
    return response.end(JSON.stringify({data: [
      {id:"paasta/synthetic",providerID:"paasta",settings:{apiKey:"synthetic-private"}},
      {id:"opencode/synthetic",providerID:"opencode"},
    ]}));
  }
  response.end(JSON.stringify({version:"fixture",pid:process.pid}));
});
engine.listen(0,"127.0.0.1");
await once(engine,"listening");
let pairing;
try {
  pairing = await startMobilePairing({
    runtime:{url:"http://127.0.0.1:"+engine.address().port,password:"synthetic"},
    valid:()=>true,
    openTunnel:options=>openMobileTunnel({...options,stateDirectory,profile}),
  });
  const issue = new URL(pairing.link);
  assert.equal(issue.protocol, "https:");
  const request = (path, headers) => fetch(new URL(path, issue), {headers,redirect:"error",signal:AbortSignal.timeout(25000)});
  assert.equal((await request("/api/info")).status,401);
  const issued = await (await request(issue.pathname)).json();
  assert(issued.token);
  assert.equal((await request(issue.pathname)).status,401);
  const headers = {authorization:"Basic "+Buffer.from("opencode:"+issued.token).toString("base64")};
  assert.deepEqual((await (await request("/api/model",headers)).json()).data,[{id:"paasta/synthetic",providerID:"paasta"}]);
  assert.deepEqual((await (await request("/api/info",headers)).json()).urls,[issue.origin]);
  assert.equal((await request("/api/credential",headers)).status,404);
  console.log("Public HTTPS relay paired a phone, verified the Paasta catalog, and refused credential routes.");
} finally {
  await pairing?.close();
  engine.close();
  engine.closeAllConnections();
  const {api, directory} = mobileRelayConfig(stateDirectory);
  const client = create({api, store:OpenTunnelStorage.xdg({env:{XDG_DATA_HOME:directory}})});
  try{await client.tunnel.remove({profile});}
  finally{await client.dispose();await rm(stateDirectory,{recursive:true,force:true});}
}
