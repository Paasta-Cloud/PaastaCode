import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, request as send } from "node:http";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { pipeline } from "node:stream/promises";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const qrVendor = new URL("../vendor/mobile-qr.cjs", import.meta.url);

const toInteger = address => address.split(".").reduce((value, octet) => (value << 8) | Number(octet), 0);
function privateAddress(address) {
  if (!isIPv4(address)) return false;
  const [a, b] = address.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function pairingNetworks(interfaces = networkInterfaces()) {
  return Object.entries(interfaces).flatMap(([name, addresses]) => (addresses ?? [])
    .filter(({ internal, address, netmask }) => !internal && privateAddress(address) && isIPv4(netmask) && netmask !== "0.0.0.0")
    .map(({ address, netmask }) => ({ name, address, netmask })));
}

function sameSubnet(address, network) {
  const mask = toInteger(network.netmask);
  return privateAddress(address) && (toInteger(address) & mask) === (toInteger(network.address) & mask);
}

function equal(left, right) {
  const value = Buffer.from(left ?? "");
  return value.length === right.length && timingSafeEqual(value, right);
}

function json(response, status, value) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  response.end(JSON.stringify(value));
}

const readRoutes = /^\/api\/(?:info|location|event|project|provider|model(?:\/default)?|agent|command|skill|form|permission\/request|session(?:\/(?:active|ses_[\w-]+)(?:\/(?:message(?:\/[\w-]+)?|inbox|view))?)?)$/;
const writeRoutes = /^\/api\/session(?:\/ses_[\w-]+(?:\/(?:prompt|interrupt|view|agent|model|command|compact|fork|revert(?:\/stage)?|background|generate|inbox(?:\/[\w-]+)?|permission\/[\w-]+\/reply|form\/[\w-]+(?:\/reply)?))?)?$/;
function allowed(method, path) {
  if (method === "GET") return readRoutes.test(path);
  if (method === "POST" && /^\/api\/experimental\/session\/ses_[\w-]+\/wait$/.test(path)) return true;
  return ["POST", "PUT", "PATCH", "DELETE"].includes(method) && writeRoutes.test(path);
}

function cleanCatalog(path, payload) {
  const provider = path === "/api/provider";
  const safe = entry => {
    if (!entry || (provider ? entry.id : entry.providerID) !== "paasta") return undefined;
    if (provider) return { id: entry.id, displayName: entry.displayName };
    const { id, modelID, providerID, name, displayName, status, enabled, type, capabilities, cost, limit, time } = entry;
    const variants = entry.variants?.map(({ id }) => ({ id }));
    return { id, modelID, providerID, name, displayName, status, enabled, type, capabilities, cost, limit, time, variants };
  };
  return { ...payload, data: Array.isArray(payload.data) ? payload.data.map(safe).filter(Boolean) : safe(payload.data) ?? null };
}

export async function startMobilePairing({ network, openTunnel, signal, runtime, valid, onClose }) {
  const listenAddress = openTunnel ? "127.0.0.1" : network.address;
  const controller = new AbortController();
  signal?.throwIfAborted();
  const engine = runtime.url;
  const configuredPassword = runtime.password;
  const code = randomBytes(24).toString("base64url");
  const password = randomBytes(32).toString("base64url");
  const authorization = Buffer.from("Basic " + Buffer.from("opencode:" + password).toString("base64"));
  const engineAuthorization = "Basic " + Buffer.from("opencode:" + configuredPassword).toString("base64");
  let expiresAt, expiration, tunnel, stopping;
  let redeemed = false;
  let origin, closed = false;
  const server = createServer({ headersTimeout: 10_000, requestTimeout: 30_000 }, async (request, response) => {
    if (!valid() || runtime.url !== engine || runtime.password !== configuredPassword) {
      json(response, 503, { message: "Open PaastaCode Desktop and pair again." });
      if (runtime.url !== engine || runtime.password !== configuredPassword) void close();
      return;
    }
    // The tunnel terminates TLS and only forwards to this dedicated loopback listener.
    const trustedPeer = openTunnel ? request.socket.remoteAddress === "127.0.0.1" : sameSubnet(request.socket.remoteAddress, network);
    if (!origin || request.headers.host !== new URL(origin).host || request.headers.origin || !trustedPeer) {
      return json(response, 403, { message: "This address is unavailable for PaastaCode pairing." });
    }
    if (!request.url?.startsWith("/") || request.url.startsWith("//")) return json(response, 400, { message: "Invalid request." });
    let target;
    try { target = new URL(request.url, engine); }
    catch { return json(response, 400, { message: "Invalid request." }); }
    if (target.origin !== engine) return json(response, 400, { message: "Invalid request." });
    if (request.method === "GET" && target.pathname.startsWith("/auth/connect/")) {
      if (redeemed || Date.now() >= expiresAt || !equal(target.pathname.slice(14), Buffer.from(code))) {
        return json(response, 401, { message: "Pairing link expired or already used." });
      }
      redeemed = true;
      return json(response, 200, { token: password, device: { name: "PaastaCode Desktop" } });
    }
    if (!redeemed || !equal(request.headers.authorization, authorization)) return json(response, 401, { message: "Pairing required." });
    if (!allowed(request.method, target.pathname)) return json(response, 404, { message: "This endpoint is unavailable to paired phones." });
    target.searchParams.delete("auth_token");
    const headers = { host: target.host, authorization: engineAuthorization };
    for (const header of ["accept", "content-type", "content-length"]) {
      if (request.headers[header] !== undefined) headers[header] = request.headers[header];
    }
    try {
      const upstream = send(target, { method: request.method, headers });
      response.once("close", () => upstream.destroy());
      const resultPromise = new Promise((resolve, reject) => {
        upstream.once("response", resolve);
        upstream.once("error", reject);
      });
      const incoming = pipeline(request, upstream);
      const [result] = await Promise.all([resultPromise, incoming]);
      if (target.pathname === "/api/info" || ["/api/model", "/api/model/default", "/api/provider"].includes(target.pathname)) {
        const chunks = [];
        for await (const chunk of result) chunks.push(chunk);
        if (result.statusCode !== 200) return json(response, result.statusCode, { message: "PaastaCode engine is unavailable." });
        const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        return json(response, 200, target.pathname === "/api/info" ? { ...payload, urls: [origin] } : cleanCatalog(target.pathname, payload));
      }
      response.writeHead(result.statusCode, {
        "content-type": result.headers["content-type"] ?? "application/json",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      await pipeline(result, response);
    } catch {
      if (!response.headersSent) json(response, 502, { message: "PaastaCode engine is unavailable." });
      else response.destroy();
    }
  });

  function close() {
    if (closed) return stopping;
    closed = true;
    signal?.removeEventListener("abort", close);
    controller.abort();
    clearTimeout(expiration);
    server.close();
    server.closeAllConnections();
    stopping = tunnel?.close().catch(() => {});
    onClose?.();
    return stopping;
  }
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, listenAddress, resolve);
    });
    signal?.throwIfAborted();
    signal?.addEventListener("abort", close, {once: true});
    if (openTunnel) {
      // Only bound the initial setup. Established connections rely on the SDK's reconnect behavior.
      const startupTimer = setTimeout(close, 150_000);
      startupTimer.unref();
      try {
        tunnel = await openTunnel({port: server.address().port, signal: controller.signal});
      } finally {
        clearTimeout(startupTimer);
      }
      if (closed) {
        await tunnel.close();
        throw new Error("Remote pairing was cancelled.");
      }
      const url = new URL(tunnel.origin);
      if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
        throw new Error("Invalid remote pairing address.");
      }
      origin = url.origin;
      void tunnel.closed.then(close, close);
    } else {
      origin = "http://" + listenAddress + ":" + server.address().port;
    }
    const link = origin + "/auth/connect/" + code;
    expiresAt = Date.now() + 120_000;
    expiration = setTimeout(() => { if (!redeemed) close(); }, expiresAt - Date.now());
    expiration.unref();
    const makeQR = require(existsSync(qrVendor) ? fileURLToPath(qrVendor) : "qrcode-generator");
    const qr = makeQR(0, "M");
    qr.addData(link);
    qr.make();
    const modules = Array.from({ length: qr.getModuleCount() }, (_, row) =>
      Array.from({ length: qr.getModuleCount() }, (_, column) => qr.isDark(row, column)));
    return { close, get redeemed() { return redeemed; }, link, expiresAt, modules };
  } catch (error) {
    close();
    throw error;
  }
}
