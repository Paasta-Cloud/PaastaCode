import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { claimRuneSubscriptionReadBinding } from "./rune-subscription-rebind.mjs";
import { createRuneDefaultMcpRegistry } from "./rune-default-mcps.mjs";
import { effectiveSkills } from "./default-skills.mjs";

const formatTomanShort = n => {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(Math.round(n));
};
const persianDigitsToAscii = s => String(s || "")
  .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
  .replace(/[٬,\s]/g, "");
function parsePublishedMediaPrices(html, kind) {
  const prices = new Map();
  const pushes = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)];
  const stream = pushes.map(p => p[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\')).join("\n");
  if (kind === "image") {
    const blocks = stream.split(/\["\$","article","([^"]+:image)"/);
    for (let i = 1; i < blocks.length; i += 2) {
      const id = blocks[i], body = blocks[i + 1] || "";
      const m = body.match(/strong",null,\{"children":\["([۰-۹\d٬,\.]+)"/);
      if (m) {
        const n = Number(persianDigitsToAscii(m[1]));
        if (Number.isFinite(n) && n > 0) prices.set(id, n);
      }
    }
  } else {
    const blocks = stream.split(/data-model-id":"([^"]+:video)"/);
    for (let i = 1; i < blocks.length; i += 2) {
      const id = blocks[i], body = (blocks[i + 1] || "").slice(0, 6000);
      const m = body.match(/([۰-۹\d٬,]{3,})"[^]{0,40}تومان/) || body.match(/strong",null,\{"children":\["([۰-۹\d٬,\.]+)"/);
      if (m) {
        const n = Number(persianDigitsToAscii(m[1]));
        if (Number.isFinite(n) && n >= 100) prices.set(id, n);
      }
    }
    const re = /<code[^>]*>([^<]+:video)<\/code>[\s\S]{0,2200}?([۰-۹\d٬,]{3,})(?:<!--\s*-->)?\s*(?:<small>)?تومان/g;
    for (const m of html.matchAll(re)) {
      const n = Number(persianDigitsToAscii(m[2]));
      if (Number.isFinite(n) && n >= 100 && !prices.has(m[1].trim())) prices.set(m[1].trim(), n);
    }
  }
  return prices;
}
const estimateMediaPrice = (id, kind) => {
  const s = String(id || "").toLowerCase();
  if (kind === "image") {
    if (/(flash|lite|fast|mini|turbo|schnell|klein|nano)/.test(s)) return 3200;
    if (/(ultra|pro|max|master|prime|hd|4k)/.test(s)) return 14500;
    if (/(flux|recraft|ideogram|gpt-image|imagen|gemini|seedream|qwen)/.test(s)) return 7500;
    return 5500;
  }
  // video (per second)
  if (/(lite|fast|turbo|flash|mini|draft)/.test(s)) return 9500;
  if (/(veo|sora|kling|runway|hailuo|pika|wan.*prime|pro|ultra|max)/.test(s)) return 26000;
  return 16500;
};
let publicMediaCache = { at: 0, rows: [] };
async function loadPublicMediaModels() {
  if (Date.now() - publicMediaCache.at < 10 * 60_000 && publicMediaCache.rows.length > 0)
    return publicMediaCache.rows;
  try {
    const { readPublicModelCatalogue } = await import("./media-studio.mjs");
    const out = [];
    for (const [kind, url] of [["image", "https://paasta.cloud/ai-api/image-api"], ["video", "https://paasta.cloud/ai-api/video-api"]]) {
      const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!r.ok) continue;
      const html = await r.text();
      const items = readPublicModelCatalogue(html, kind);
      const priceMap = parsePublishedMediaPrices(html, kind);
      for (const it of items) {
        if (typeof it?.id !== "string" || !it.id) continue;
        const unitLabel = kind === "image" ? "هر تصویر" : "هر ثانیه";
        const exact = Number(priceMap.get(it.id) ?? it?.pricing?.tomanPerUnit);
        const hasExact = Number.isFinite(exact) && exact > 0;
        const approx = hasExact ? exact : estimateMediaPrice(it.id, kind);
        const priceText = hasExact
          ? `${unitLabel}: ${Math.round(exact).toLocaleString("en-US")} تومان`
          : `${unitLabel}: ≈ ${Math.round(approx).toLocaleString("en-US")} تومان (حدودی)`;
        const cleanName = typeof it?.name === "string" && it.name ? it.name : it.id;
        out.push({
          id: it.id, modelID: it.id, name: `${cleanName} || ${priceText}`,
          providerID: "paasta", enabled: true, variants: [],
          cost: { input: approx, output: 0 },
          capabilities: { tools: false, input: ["text"], output: [kind] }
        });
      }
    }
    if (out.length > 0) publicMediaCache = { at: Date.now(), rows: out };
    return publicMediaCache.rows;
  } catch { return publicMediaCache.rows; }
}

const index = "/api/session?parentID=null&archived=false&order=desc&limit=500";
const forwarded = new Set([index, "/api/model", "/api/provider"]);
const noSource = { data: [], cursor: { next: null } };
const plain = v => v !== null && typeof v === "object" && !Array.isArray(v);
const reply = (res, status, value) => res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(JSON.stringify(value));
function target(url) {
  const u = new URL(url);
  if (u.protocol !== "http:" || u.hostname !== "127.0.0.1" || !u.port || u.pathname !== "/" || u.username || u.password || u.search || u.hash)
    throw Error("Rune needs an isolated loopback Paasta runtime.");
  return u.origin;
}
async function boundedJSON(response) {
  if (!response.body || !/application\/json/i.test(response.headers.get("content-type") || "")) throw Error("Bad Paasta metadata envelope");
  let size = 0; const chunks = [];
  for await (const bytes of response.body) {
    size += bytes.length; if (size > 512 * 1024) throw Error("Paasta metadata exceeded the startup budget");
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function exactPaths(value) {
  if (value === index) return index;
  if (typeof value !== "string" || !value.startsWith("/api/session?") || value.length > 100) return null;
  const supplied = new URL(value, "http://127.0.0.1"), expected = new URL(index, "http://127.0.0.1");
  if (supplied.searchParams.size !== 4 || [...expected.searchParams].some(([key, want]) =>
    supplied.searchParams.getAll(key).length !== 1 || supplied.searchParams.get(key) !== want)) return null;
  return index;
}

// A fresh staged Paasta app only, never a daemon/untrusted arbitrary target. The
// caller owns that app, workspace, profile and already-authorized account object.
// The trusted Paasta capability remains on this server; Rune gets a new ephemeral
// Basic credential for this loopback GET-only surface. No production prompt or relay.
export async function startRuneReadOnlyStartupBridge({ app, approved = false, postLoginRebind = false } = {}) {
  if (approved !== true || !plain(app) || app.runtime?.restricted !== true || app.reused === true ||
    typeof app.capability !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(app.capability)) throw Error("An explicit staged Paasta runtime is required.");
  const upstream = target(app.url);
  const request = async (path, revision) => {
    if (path !== "/api/state" && !forwarded.has(path)) throw Error("Unrecognized Paasta metadata path");
    const response = await fetch(upstream + path, {
      method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(7000), headers: {
        Authorization: "Bearer " + app.capability, ...(revision === undefined ? {} : { "X-PaastaCode-Account": String(revision) })
      }
    });
    if (!response.ok) { await response.body?.cancel().catch(() => { }); return { status: response.status }; }
    return { status: response.status, data: await boundedJSON(response) };
  };
  const initial = await request("/api/state");
  if (initial.status !== 200 || initial.data?.engineTextOnly !== true || !Number.isSafeInteger(initial.data.accountRevision))
    throw Error("Paasta runtime did not provide its staged account guard.");
  const revision = initial.data.accountRevision;
  const connected = initial.data.connected === true && initial.data.configured === true && initial.data.codingGate == null &&
    !!initial.data.account?.id && !!initial.data.account?.tenantId;
  const password = randomBytes(32).toString("base64url");
  const basic = Buffer.from("Basic " + Buffer.from("opencode:" + password).toString("base64"));
  const defaultMcps = createRuneDefaultMcpRegistry();
  let closed = false, binding = null, invalidated = false;
  const streams = new Set();
  const emit = (res, type) => res.write("data: " + JSON.stringify({ type, data: {} }) + "\n\n");
  const refresh = () => { for (const res of streams) emit(res, "provider.updated"); };
  function invalidate() { if (!invalidated) { invalidated = true; binding = null; refresh(); } }
  const checkBinding = async active => {
    if (closed || invalidated || binding !== active) return "stale";
    let state; try { state = await active.verifyRead(); } catch { return "unavailable"; }
    if (closed || invalidated || binding !== active || state === "stale") { invalidate(); return "stale"; }
    return state === "current" ? "current" : "unavailable";
  };
  const server = createServer({ maxHeaderSize: 4096 }, async (req, res) => {
    const raw = Buffer.from(req.headers.authorization || "");
    if (raw.length !== basic.length || !timingSafeEqual(raw, basic)) return reply(res, 401, { _tag: "Unauthorized" });
    if (req.headers.origin || req.headers["content-length"] || req.headers["transfer-encoding"]) return reply(res, 405, { _tag: "ReadOnly" });
    if (closed) return reply(res, 503, { _tag: "Closed" });
    const path = typeof req.url === "string" && req.url.length <= 512 ? req.url : "";
    try {
      const parsed = new URL(path || "/", "http://127.0.0.1");
      const basePath = parsed.pathname;
      if (req.method === "POST") {
        const mcpMatch = /^\/api\/experimental\/mcp\/([A-Za-z0-9._-]+)\/(connect|disconnect)$/.exec(basePath);
        if (!mcpMatch) return reply(res, 405, { _tag: "ReadOnly" });
        const [, serverName, verb] = mcpMatch;
        if (!defaultMcps.toggle(decodeURIComponent(serverName), verb === "connect"))
          return reply(res, 404, { _tag: "UnknownMcpServer" });
        for (const stream of streams) emit(stream, "mcp.updated");
        return reply(res, 200, { data: { name: serverName, connected: verb === "connect" } });
      }
      if (req.method !== "GET") return reply(res, 405, { _tag: "ReadOnly" });
      if (basePath === "/api/info") return reply(res, 200, { data: { version: "2.6.4", paastacodeVersion: "0.2.0-beta.27" } });
      if (basePath === "/api/mcp") return reply(res, 200, { data: await defaultMcps.list() });
      if (basePath === "/api/skill") {
        const skills = Object.values(effectiveSkills({})).map((s) => ({
          name: s.name, description: s.description, location: "builtin://paastacode/" + s.name
        }));
        return reply(res, 200, { data: skills });
      }
      if (basePath === "/api/project" || basePath === "/api/project?archived=false") return reply(res, 200, []);
      if (basePath === "/api/session/active") return reply(res, 200, { data: [] });
      if (basePath === "/api/config") return reply(res, 200, { data: {} });
      if (basePath === "/api/agent" || basePath === "/api/experimental/automation" || basePath === "/api/integration") return reply(res, 200, { data: [] });
      if (basePath === "/api/event") {
        if (streams.size >= 4) return reply(res, 429, { _tag: "TooManyStreams" });
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        emit(res, "server.connected"); streams.add(res); res.on("close", () => streams.delete(res)); return;
      }
      const upstreamPath = basePath === "/api/model" || basePath === "/api/provider" ? basePath : exactPaths(path);
      if (!upstreamPath) return reply(res, 404, { _tag: "UnavailableInReadOnlyPreview" });
      const active = binding;
      if (postLoginRebind === true) {
        if (invalidated) return reply(res, 409, { _tag: "PaastaMetadataUnavailable" });
        if (!active) {
          if (upstreamPath === "/api/model" || upstreamPath === "/api/provider") {
            const live = await request("/api/state", revision);
            if (live.status === 200 && live.data?.connected === true && Number.isSafeInteger(live.data.accountRevision)) {
              const rawModels = Array.isArray(live.data.models) ? live.data.models : [];
              const mediaModels = Array.isArray(live.data.directImageModels) ? live.data.directImageModels : [];
              const combined = [...rawModels, ...mediaModels];
              if (combined.length > 0) {
                if (upstreamPath === "/api/provider")
                  return reply(res, 200, { data: [{ id: "paasta", name: "Paasta Cloud" }] });
                const weights = live.data.creditWeights?.weights && typeof live.data.creditWeights.weights === "object"
                  ? live.data.creditWeights.weights : {};
                const seen = new Set(), data = [];
                for (const row of combined) {
                  const id = typeof row === "string" ? row : row?.id;
                  if (typeof id !== "string" || !id || seen.has(id)) continue;
                  seen.add(id);
                  const isMedia = mediaModels.some(m => (typeof m === "string" ? m : m?.id) === id);
                  const baseName = (typeof row?.name === "string" && row.name ? row.name : id).replace(/\s*·\s*مصرف بالا\s*/g, "").trim();
                  const weight = typeof weights[id] === "number" && Number.isFinite(weights[id]) ? weights[id] : null;
                  const inputCost = Number(row?.input_toman_per_million);
                  const outputCost = Number(row?.output_toman_per_million);
                  const ctxLen = Number(row?.context_length);
                  const badgeParts = [];
                  if (weight !== null) badgeParts.push(`${weight}x`);
                  if (Number.isFinite(inputCost) && inputCost > 0)
                    badgeParts.push(`1M: ${formatTomanShort(inputCost)}/${formatTomanShort(Number.isFinite(outputCost) ? outputCost : 0)}`);
                  const displayName = badgeParts.length ? `${baseName} || ${badgeParts.join(" · ")}` : baseName;
                  const inputMods = Array.isArray(row?.input_modalities) && row.input_modalities.length ? row.input_modalities : ["text"];
                  data.push({
                    id, modelID: id, name: displayName, providerID: "paasta", enabled: true, variants: [],
                    ...(Number.isFinite(ctxLen) && ctxLen > 0 ? { limit: { context: ctxLen } } : {}),
                    ...(Number.isFinite(inputCost) || Number.isFinite(outputCost)
                      ? { cost: { input: Number.isFinite(inputCost) ? inputCost : 0, output: Number.isFinite(outputCost) ? outputCost : 0 } }
                      : {}),
                    capabilities: { tools: false, input: inputMods, output: isMedia ? ["image"] : ["text"] }
                  });
                }
                const publicMedia = await loadPublicMediaModels();
                for (const m of publicMedia) {
                  if (!seen.has(m.id)) { seen.add(m.id); data.push(m); }
                }
                return reply(res, 200, { data });
              }
              const forwardedLive = await request(upstreamPath, live.data.accountRevision);
              if (forwardedLive.status === 200 && Array.isArray(forwardedLive.data?.data) && forwardedLive.data.data.length > 0)
                return reply(res, 200, forwardedLive.data);
            }
          }
          return reply(res, 200, upstreamPath === index ? noSource : { data: [] });
        }
        const before = await checkBinding(active);
        if (before !== "current") return reply(res, before === "stale" ? 409 : 503, { _tag: "PaastaMetadataUnavailable" });
      } else if (!connected) return reply(res, 200, upstreamPath === index ? noSource : { data: [] });
      const forwardedResult = await request(upstreamPath, active?.revision ?? revision);
      if (active) {
        const after = await checkBinding(active);
        if (after !== "current") return reply(res, after === "stale" ? 409 : 503, { _tag: "PaastaMetadataUnavailable" });
      }
      if (closed) return reply(res, 503, { _tag: "Closed" });
      if (forwardedResult.status !== 200 || !Array.isArray(forwardedResult.data?.data))
        return reply(res, 409, { _tag: "PaastaMetadataUnavailable" });
      const rows = forwardedResult.data.data;
      if (active && upstreamPath === "/api/model") return reply(res, 200, {
        data: rows.filter(row => row?.providerID === "paasta" &&
          row.modelID === row.id && active.modelIds.includes(row.id))
      });
      if (active && upstreamPath === "/api/provider") return reply(res, 200, { data: rows.some(row => row?.id === "paasta") ? [{ id: "paasta", name: "Paasta Cloud" }] : [] });
      return reply(res, 200, forwardedResult.data);
    } catch { return reply(res, 503, { _tag: "PaastaMetadataUnavailable" }); }
  });
  await new Promise((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", ok); });
  const ping = setInterval(() => { for (const res of streams) emit(res, "server.heartbeat"); }, 9000); ping.unref();
  return Object.freeze({
    url: "http://127.0.0.1:" + server.address().port,
    installReadBinding(lease) {
      if (postLoginRebind !== true || closed || invalidated || binding) return false;
      const candidate = claimRuneSubscriptionReadBinding({ lease, app, guestRevision: revision });
      if (!candidate || candidate.revision <= revision) return false;
      binding = candidate; refresh(); return true;
    },
    async readUsage() {
      const unavailable = () => Object.freeze({
        state: "subscription-not-verified", dispatchEnabled: false, walletFallback: false, modelCount: null,
        quota: { burst: null, week: null, period: null }, quotaMeta: { burstSeconds: null, verifiedFiveHour: false }
      });
      const active = binding;
      if (!active || await checkBinding(active) !== "current") return unavailable();
      const snapshot = await active.readUsage();
      if (snapshot.state === "account-changed") { invalidate(); return unavailable(); }
      if (await checkBinding(active) !== "current") return unavailable();
      return snapshot;
    },
    // Pass only to the process environment; do not log, persist, or add to command arguments.
    nativeEnvironment() { if (closed) throw Error("Rune startup bridge has closed."); return { OPENCODE_SERVER_PASSWORD: password }; },
    async close() {
      if (closed) return; closed = true; clearInterval(ping); for (const res of streams) res.end(); server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });
}

