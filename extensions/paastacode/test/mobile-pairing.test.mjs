import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { pairingNetworks, startMobilePairing } from "../src/mobile-pairing.mjs";

test("pairing offers only private IPv4 addresses with a subnet mask", () => {
  const networks = pairingNetworks({
    "Wi-Fi": [
      { address: "192.168.10.8", netmask: "255.255.255.0" },
      { address: "8.8.8.8", netmask: "255.255.255.0" },
      { address: "169.254.2.3", netmask: "255.255.0.0" },
      { address: "10.1.0.3", netmask: "0.0.0.0" },
    ],
    loopback: [{ address: "127.0.0.1", netmask: "255.0.0.0", internal: true }],
  });
  assert.deepEqual(networks, [{ name: "Wi-Fi", address: "192.168.10.8", netmask: "255.255.255.0" }]);
});

const network = pairingNetworks()[0];
test("a one-time LAN link authorizes sessions and exposes only Paasta models with public metadata", { skip: !network }, async () => {
  const calls = [];
  const engine = createServer((request, response) => {
    calls.push({ path: request.url, authorization: request.headers.authorization });
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/api/model") {
      return response.end(JSON.stringify({ data: [
        { id: "paasta/model", providerID: "paasta", settings: { apiKey: "fixture-private" }, variants: [{ id: "low", headers: { authorization: "fixture-private" } }] },
        { id: "opencode/model", providerID: "opencode" },
      ] }));
    }
    response.end(JSON.stringify({ data: [], urls: ["http://127.0.0.1:8000"] }));
  });
  await new Promise(resolve => engine.listen(0, "127.0.0.1", resolve));
  const runtime = { url: "http://127.0.0.1:" + engine.address().port, password: "fixture" };
  let valid = true;
  const pairing = await startMobilePairing({ network, runtime, valid: () => valid });
  try {
    assert(pairing.modules.length > 20);
    const origin = new URL(pairing.link).origin;
    assert.equal((await fetch(origin + "/api/info")).status, 401);
    assert.equal((await fetch(origin + "/auth/connect/invalid")).status, 401);
    assert.equal((await fetch(pairing.link, { headers: { Origin: "https://example.test" } })).status, 403);
    const { token } = await (await fetch(pairing.link)).json();
    assert(token && token !== runtime.password);
    assert(pairing.redeemed);
    assert.equal((await fetch(pairing.link)).status, 401);

    const headers = { Authorization: "Basic " + Buffer.from("opencode:" + token).toString("base64") };
    const catalog = await (await fetch(origin + "/api/model", { headers })).json();
    assert.deepEqual(catalog.data, [{ id: "paasta/model", providerID: "paasta", variants: [{ id: "low" }] }]);
    assert.deepEqual((await (await fetch(origin + "/api/info", { headers })).json()).urls, [origin]);
    assert((await fetch(origin + "/api/session/ses_fixture/prompt", { method: "POST", headers, body: "{}" })).ok);
    for (const path of ["/api/experimental/session/ses_fixture/wait", "/api/session/ses_fixture/view"]) {
      assert((await fetch(origin + path, { method: "POST", headers, body: "{}" })).ok);
    }
    for (const [path, method] of [["/api/credential", "GET"], ["/api/pair", "POST"], ["/api/session", "OPTIONS"], ["/api/fs/read/example", "GET"]]) {
      assert.equal((await fetch(origin + path, { method, headers })).status, 404);
    }
    assert.equal(calls.length, 5);
    assert(calls.every(call => call.authorization === "Basic " + Buffer.from("opencode:fixture").toString("base64")));

    valid = false;
    assert.equal((await fetch(origin + "/api/session", { headers })).status, 503);
    pairing.close();
    await assert.rejects(fetch(origin + "/api/info", { headers }));
  } finally {
    pairing.close();
    await new Promise(resolve => engine.close(resolve));
  }
});
