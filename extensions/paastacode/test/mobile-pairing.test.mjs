import assert from "node:assert/strict";
import { createServer, request as send } from "node:http";
import { test } from "node:test";
import { pairingNetworks, startMobilePairing } from "../src/mobile-pairing.mjs";
import { mobileRelayConfig, openMobileTunnel } from "../src/mobile-tunnel.mjs";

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

test("internet pairing keeps the broker on loopback and checks the public host and phone credential", async () => {
  const engine = createServer((_, response) => response.end(JSON.stringify({version: "fixture"})));
  await new Promise(resolve => engine.listen(0, "127.0.0.1", resolve));
  const runtime = {url: "http://127.0.0.1:" + engine.address().port, password: "fixture-engine-secret"};
  const external = "https://paasta.example.test";
  const tunnelEnd = Promise.withResolvers();
  let port, closes = 0;
  let pairing;
  try {
    pairing = await startMobilePairing({
      runtime, valid: () => true,
      async openTunnel(options) {
        port = options.port;
        return {origin: external, closed: tunnelEnd.promise, async close() { closes++; tunnelEnd.resolve(); }};
      },
    });
    function request(path, headers = {}, host = new URL(external).host) {
      return new Promise((resolve, reject) => {
        const request = send({host: "127.0.0.1", port, path, headers: {...headers, Host: host}}, async response => {
          try {
            const chunks = [];
            for await (const chunk of response) chunks.push(chunk);
            resolve({status: response.statusCode, data: JSON.parse(Buffer.concat(chunks).toString())});
          } catch (error) { reject(error); }
        });
        request.once("error", reject);
        request.end();
      });
    }
    const link = new URL(pairing.link);
    assert.equal(link.origin, external);
    assert.equal((await request("/api/info", {}, "some-other.example.test")).status, 403);
    assert.equal((await request("/api/info")).status, 401);
    assert.equal((await request(link.pathname, {Origin: "https://unrelated.example.test"})).status, 403);
    const redeemed = await request(link.pathname);
    assert.equal(redeemed.status, 200);
    assert.notEqual(redeemed.data.token, runtime.password);
    assert.equal((await request(link.pathname)).status, 401);
    const headers = {Authorization: "Basic " + Buffer.from("opencode:" + redeemed.data.token).toString("base64")};
    assert.deepEqual((await request("/api/info", headers)).data.urls, [external]);
    assert.equal((await request("/api/credential", headers)).status, 404);
    tunnelEnd.resolve();
    await new Promise(resolve => setImmediate(resolve));
    await assert.rejects(request("/api/info", headers));
    assert.equal(closes, 1);
  } finally {
    pairing?.close();
    await new Promise(resolve => engine.close(resolve));
  }
});

test("cancelled relay setup closes the private pairing listener", async () => {
  const stop = new AbortController();
  const ready = Promise.withResolvers();
  const pending = startMobilePairing({
    runtime: {url:"http://127.0.0.1:1",password:"unused"}, valid: () => true, signal: stop.signal,
    async openTunnel({port, signal}) {
      ready.resolve(port);
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), {once:true}));
    },
  });
  const failure = assert.rejects(pending);
  const port = await ready.promise;
  stop.abort();
  await failure;
  await assert.rejects(fetch("http://127.0.0.1:" + port + "/api/info"));
});
test("self-hosted relays keep separate tunnel identities and require an HTTPS origin", () => {
  const state = "test-state";
  assert.equal(mobileRelayConfig(state, "https://opentunnel.xyz").directory, state);
  const relay = mobileRelayConfig(state, "https://relay.example.com/");
  assert.equal(relay.api, "https://relay.example.com");
  assert.notEqual(relay.directory, state);
  assert.notEqual(relay.directory, mobileRelayConfig(state, "https://other.example.com").directory);
  assert.throws(() => mobileRelayConfig(state, "http://relay.example.com"), /valid HTTPS address/);
  assert.throws(() => mobileRelayConfig(state, "https://user:pass@relay.example.com"), /valid HTTPS address/);
});

test("unreachable or unhealthy relay gets a specific error before provisioning", async (t) => {
  const {api} = mobileRelayConfig("test-state");
  const options = {port: 1, stateDirectory: "test-state", profile: "test", signal: new AbortController().signal};
  const request = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.href, api + "/health");
    assert.equal(init.redirect, "error");
    throw new TypeError("fetch failed");
  });
  await assert.rejects(openMobileTunnel(options), /cannot reach the remote pairing relay/);
  request.mock.mockImplementationOnce(async () => new Response(null, {status: 503}));
  await assert.rejects(openMobileTunnel(options), /remote pairing relay is unavailable/);
  assert.equal(request.mock.callCount(), 2);
});
