import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { spawn } from "node:child_process";
import { lstat, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { waitForEngineReady } from "./engine-ready.mjs";
import { cleanProxyEnv, resolvePaastaCliBinary } from "./rune-default-mcps.mjs";

const AI_BASE = "https://console.paasta.cloud/api/ai/v1";
const RELAY_TOKEN_ENV = "PAASTA_OPENCODE_RELAY_TOKEN";

function defaultEngineBinary() {
  if (process.env.PAASTA_ENGINE_BIN && existsSync(process.env.PAASTA_ENGINE_BIN)) {
    return process.env.PAASTA_ENGINE_BIN;
  }
  const bundled = fileURLToPath(
    new URL(
      process.platform === "win32" ? "../engine-v2/opencode.exe" : "../engine-v2/opencode",
      import.meta.url,
    ),
  ).replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
  return bundled;
}

const formatTomanShort = (n) => {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(Math.round(n));
};

function lastUserPromptText(messages) {
  if (!Array.isArray(messages)) return "";
  const msg = [...messages].reverse().find((m) => m?.role === "user");
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .filter((p) => p?.type === "text" && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n");
  }
  return "";
}

function sendChatCompletionResponse(res, { model, content, stream }) {
  const id = "chatcmpl-" + randomBytes(8).toString("hex");
  const created = Math.floor(Date.now() / 1000);
  if (!stream) {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(
      JSON.stringify({
        id,
        object: "chat.completion",
        created,
        model,
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
        usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      }),
    );
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
  });
  const chunk1 = {
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: null }],
  };
  const chunk2 = {
    id,
    object: "chat.completion.chunk",
    created,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
  };
  res.write(`data: ${JSON.stringify(chunk1)}\n\n`);
  res.write(`data: ${JSON.stringify(chunk2)}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

async function resolveStateBase() {
  return process.env.PAASTACODE_HOME
    || (process.platform === "win32"
      ? join(process.env.PAASTA_CLI_LOCALAPPDATA || process.env.LOCALAPPDATA || "", "PaastaCode", "state")
      : process.platform === "darwin"
        ? join(process.env.HOME || "", "Library", "Application Support", "PaastaCode", "state")
        : join(process.env.XDG_DATA_HOME || join(process.env.HOME || "", ".local", "share"), "PaastaCode", "state"));
}

async function recordUsageEvent(entry) {
  try {
    const { appendFile, readFile, stat } = await import("node:fs/promises");
    const base = await resolveStateBase();
    if (!base) return;
    await mkdir(base, { recursive: true });
    const file = join(base, "usage-events.jsonl");
    const line = JSON.stringify({
      ts: Date.now(),
      model: String(entry.model || "unknown").slice(0, 120),
      kind: entry.kind === "image" || entry.kind === "video" ? entry.kind : "chat",
      status: Number(entry.status) || 0,
      duration_ms: Math.max(0, Math.round(Number(entry.durationMs) || 0)),
      prompt_tokens: Math.max(0, Math.round(Number(entry.promptTokens) || 0)),
      completion_tokens: Math.max(0, Math.round(Number(entry.completionTokens) || 0)),
      total_tokens: Math.max(0, Math.round(Number(entry.totalTokens) || 0)),
    }) + "\n";
    await appendFile(file, line, "utf8");
    const st = await stat(file).catch(() => null);
    if (st && st.size > 512 * 1024) {
      const lines = (await readFile(file, "utf8")).trim().split("\n").slice(-500);
      await writeFile(file, lines.join("\n") + "\n", "utf8");
    }
  } catch {}
}

function extractUsageFromText(text) {
  if (!text) return null;
  const matches = text.match(/"usage"\s*:\s*\{[^{}]*\}/g);
  if (!matches || !matches.length) return null;
  for (let i = matches.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(`{${matches[i]}}`);
      const u = parsed?.usage;
      if (u && (Number.isFinite(u.total_tokens) || Number.isFinite(u.prompt_tokens) || Number.isFinite(u.completion_tokens))) {
        const promptTokens = Number(u.prompt_tokens) || 0;
        const completionTokens = Number(u.completion_tokens) || 0;
        const totalTokens = Number(u.total_tokens) || (promptTokens + completionTokens);
        return { promptTokens, completionTokens, totalTokens };
      }
    } catch {}
  }
  return null;
}

async function readSavedCustomApiKey() {
  try {
    const { readFileSync } = await import("node:fs");
    const base = process.env.PAASTACODE_HOME
      || (process.platform === "win32"
        ? join(process.env.PAASTA_CLI_LOCALAPPDATA || process.env.LOCALAPPDATA || "", "PaastaCode", "state")
        : process.platform === "darwin"
          ? join(process.env.HOME || "", "Library", "Application Support", "PaastaCode", "state")
          : join(process.env.XDG_DATA_HOME || join(process.env.HOME || "", ".local", "share"), "PaastaCode", "state"));
    const keyPath = join(base, "api-key.txt");
    if (!existsSync(keyPath)) return "";
    const val = readFileSync(keyPath, "utf8").trim();
    return /^[A-Za-z0-9_.-]{16,255}$/.test(val) ? val : "";
  } catch {
    return "";
  }
}

async function resolveMediaKey(account, context) {
  const envKey = (process.env.PAASTA_MEDIA_KEY || process.env.PAASTA_WALLET_AI_KEY || "").trim();
  if (/^[A-Za-z0-9_.-]{16,255}$/.test(envKey)) return envKey;
  const savedTxt = await readSavedCustomApiKey();
  if (savedTxt) return savedTxt;
  const owner = context?.account?.id;
  if (owner && process.platform === "win32") {
    const { readPrivate, stateHome } = await import("./account.mjs");
    const hash = createHash("sha256").update(owner).digest("hex");
    const saved = await readPrivate(join(stateHome, "media-studio", hash, "key.dat")).catch(() => null);
    if (saved?.key && /^[A-Za-z0-9_.-]{16,255}$/.test(saved.key)) return saved.key;
  }
  return account?.credentials?.aiKey || "";
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return messages;
  return messages.map((m) => (m && m.role === "developer" ? { ...m, role: "system" } : m));
}

export async function fetchLivePaastaModels(account) {
  const aiKey = account?.credentials?.aiKey;
  if (!aiKey) return { models: {}, defaultModelID: null, count: 0, imageCount: 0, videoCount: 0, chatCount: 0 };
  const headers = { Authorization: `Bearer ${aiKey}` };
  let weights = {};
  let context = null;
  try {
    context = await Promise.race([
      account.context(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("context-timeout")), 6000)),
    ]);
    const cw = context?.creditWeights;
    if (cw?.weights && typeof cw.weights === "object") weights = cw.weights;
    else if (cw && typeof cw === "object" && !Array.isArray(cw)) weights = cw;
  } catch {}

  const models = {};
  let firstChat = null;
  let chatCount = 0;
  let imageCount = 0;
  let videoCount = 0;

  // 1) Chat & Agent models
  try {
    const r = await fetch(`${AI_BASE}/models`, { headers, signal: AbortSignal.timeout(12000) });
    if (r.ok) {
      const data = await r.json();
      const rows = Array.isArray(data?.data) ? data.data : [];
      rows.sort((a, b) => (Number(a?.input_toman_per_million) || 9e9) - (Number(b?.input_toman_per_million) || 9e9));
      for (const row of rows) {
        const id = row?.id;
        if (typeof id !== "string" || !id || models[id]) continue;
        const baseName = String(row?.name || id).replace(/\s*·\s*مصرف بالا\s*/g, "").trim();
        const w = typeof weights[id] === "number" && Number.isFinite(weights[id]) ? weights[id] : null;
        const inCost = Number(row?.input_toman_per_million);
        const outCost = Number(row?.output_toman_per_million);
        const ctx = Number(row?.context_length);
        const maxOut = Number(row?.max_output_tokens);
        const badge = [];
        if (w !== null) badge.push(`${w}x`);
        if (Number.isFinite(inCost) && inCost > 0) {
          badge.push(`1M: ${formatTomanShort(inCost)}/${formatTomanShort(Number.isFinite(outCost) ? outCost : 0)}`);
        }
        const displayName = badge.length ? `${baseName} || ${badge.join(" · ")}` : baseName;
        const inputMods = Array.isArray(row?.input_modalities)
          ? row.input_modalities.flatMap((m) => (m === "file" ? ["pdf"] : ["text", "image", "pdf"].includes(m) ? [m] : []))
          : ["text"];
        if (!inputMods.includes("text")) inputMods.unshift("text");
        if (/gemini|claude|gpt-4|gpt-5|qwen.*vl|kimi|omni/i.test(id) && !inputMods.includes("image")) {
          inputMods.push("image");
        }
        const contextLimit = Number.isFinite(ctx) && ctx > 4096 ? Math.floor(ctx) : 131072;
        const outputLimit = Math.min(
          contextLimit,
          Number.isFinite(maxOut) && maxOut >= 1024 ? Math.floor(maxOut) : 16384,
        );
        const supported = Array.isArray(row?.supported_parameters) ? row.supported_parameters : [];
        const supportsReasoning = supported.includes("reasoning_effort") || supported.includes("reasoning");
        models[id] = {
          modelID: id,
          name: displayName,
          capabilities: {
            tools: true,
            input: inputMods,
            output: ["text"],
          },
          limit: { context: contextLimit, output: outputLimit },
          ...(supportsReasoning
            ? {
                variants: [
                  { id: "low", body: { reasoning_effort: "low" } },
                  { id: "medium", body: { reasoning_effort: "medium" } },
                  { id: "high", body: { reasoning_effort: "high" } },
                ],
              }
            : {}),
        };
        if (!firstChat) firstChat = id;
        chatCount++;
      }
    }
  } catch {}

  // 2) Image generation models
  try {
    const r = await fetch(`${AI_BASE}/images`, { headers, signal: AbortSignal.timeout(12000) });
    if (r.ok) {
      const data = await r.json();
      const rows = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      for (const row of rows) {
        const id = row?.id ?? row?.model;
        if (typeof id !== "string" || !id || models[id]) continue;
        const cleanName = String(row?.name || id).trim();
        const price = Number(row?.price_toman_per_image);
        const estImg = (() => {
          const s = id.toLowerCase();
          if (/(flash|lite|fast|mini|turbo|schnell|klein|nano)/.test(s)) return 3200;
          if (/(ultra|pro|max|master|prime|hd|4k)/.test(s)) return 14500;
          if (/(flux|recraft|ideogram|gpt-image|imagen|gemini|seedream|qwen)/.test(s)) return 7500;
          return 5500;
        })();
        const priceLabel = Number.isFinite(price) && price > 0
          ? `هر تصویر: ${Math.round(price).toLocaleString("en-US")} تومان`
          : `هر تصویر: ≈ ${estImg.toLocaleString("en-US")} تومان (حدودی)`;
        models[id] = {
          modelID: id,
          name: `${cleanName} || ${priceLabel}`,
          capabilities: { tools: false, input: ["text"], output: ["text"] },
          limit: { context: 16384, output: 4096 },
        };
        imageCount++;
      }
    }
  } catch {}

  // 3) Video generation models
  try {
    const r = await fetch(`${AI_BASE}/videos/models`, { headers, signal: AbortSignal.timeout(12000) });
    if (r.ok) {
      const data = await r.json();
      const rows = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      for (const row of rows) {
        const id = row?.id ?? row?.model;
        if (typeof id !== "string" || !id || models[id]) continue;
        const cleanName = String(row?.name || id).trim();
        const tariffs = Array.isArray(row?.video_tariffs) ? row.video_tariffs : [];
        const minSec = tariffs
          .map((t) => Number(t?.tomanPerSecond ?? t?.toman_per_second))
          .filter((n) => Number.isFinite(n) && n > 0)
          .sort((a, b) => a - b)[0];
        const rawSec = Number(row?.toman_per_second ?? row?.video_tariff?.tomanPerSecond ?? minSec);
        const estVid = (() => {
          const s = id.toLowerCase();
          if (/(lite|fast|turbo|flash|mini|draft)/.test(s)) return 9500;
          if (/(veo|sora|kling|runway|hailuo|pika|wan.*prime|pro|ultra|max)/.test(s)) return 26000;
          return 16500;
        })();
        const priceLabel = Number.isFinite(rawSec) && rawSec > 0
          ? `هر ثانیه: ${Math.round(rawSec).toLocaleString("en-US")} تومان`
          : `هر ثانیه: ≈ ${estVid.toLocaleString("en-US")} تومان (حدودی)`;
        models[id] = {
          modelID: id,
          name: `${cleanName} || ${priceLabel}`,
          capabilities: { tools: false, input: ["text"], output: ["text"] },
          limit: { context: 16384, output: 4096 },
        };
        videoCount++;
      }
    }
  } catch {}

  return {
    models,
    context,
    defaultModelID: models["qwen/qwen4-35b-a3b"] ? "qwen/qwen4-35b-a3b" : firstChat,
    count: chatCount + imageCount + videoCount,
    chatCount,
    imageCount,
    videoCount,
  };
}

async function handleMediaChat(res, { body, aiKey, model }) {
  const prompt = lastUserPromptText(body?.messages).trim();
  const stream = body?.stream !== false;
  if (!prompt) {
    return sendChatCompletionResponse(res, {
      model,
      stream,
      content: "لطفاً یک توضیح (prompt) برای تولید رسانه بنویسید.",
    });
  }
  const headers = {
    Authorization: `Bearer ${aiKey}`,
    "Content-Type": "application/json",
  };
  try {
    if (model.endsWith(":image")) {
      const r = await fetch(`${AI_BASE}/images/generations`, {
        method: "POST",
        headers,
        body: JSON.stringify({ model, prompt, n: 1 }),
        signal: AbortSignal.timeout(90000),
      });
      const text = await r.text();
      let data = null;
      try { data = JSON.parse(text); } catch {}
      if (!r.ok) {
        const msg = data?.error?.message ?? data?.message ?? text.slice(0, 300);
        const hint = r.status === 400 && msg.includes("مدیریت‌شده")
          ? "\n\nتوضیح: سرور پاستاکلود کاتالوگ و قیمت ۵۸ مدل تصویرساز را با حساب متصل برمی‌گرداند، اما تولید تصویر نیازمند یک کلید عادی کیف پول از `https://console.paasta.cloud/ai/keys` است."
          : "";
        return sendChatCompletionResponse(res, {
          model,
          stream,
          content: `خطا در تولید تصویر (${r.status}): ${msg}${hint}`,
        });
      }
      const item = data?.data?.[0];
      const url = item?.url;
      const b64 = item?.b64_json;
      const content = url
        ? `تصویر با مدل \`${model}\` تولید شد:\n\n![تصویر تولید شده](${url})\n\nلینک: ${url}`
        : b64
          ? `تصویر با مدل \`${model}\` تولید شد (بایت‌های تصویر با موفقیت دریافت شدند، حجم base64: ${b64.length}).`
          : `پاسخ دریافت شد:\n\`\`\`json\n${text.slice(0, 600)}\n\`\`\``;
      return sendChatCompletionResponse(res, { model, stream, content });
    }

    // Video generation
    const r = await fetch(`${AI_BASE}/videos`, {
      method: "POST",
      headers,
      body: JSON.stringify({ model, prompt, duration: 1 }),
      signal: AbortSignal.timeout(90000),
    });
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch {}
    if (!r.ok) {
      const msg = data?.error?.message ?? data?.message ?? text.slice(0, 300);
      const hint = r.status === 400 && msg.includes("مدیریت‌شده")
        ? "\n\nتوضیح: سرور پاستاکلود کاتالوگ و قیمت ۲۷ مدل ویدیوساز را با حساب متصل برمی‌گرداند، اما تولید ویدیو نیازمند یک کلید عادی کیف پول از `https://console.paasta.cloud/ai/keys` است."
        : "";
      return sendChatCompletionResponse(res, {
        model,
        stream,
        content: `خطا در تولید ویدیو (${r.status}): ${msg}${hint}`,
      });
    }
    const jobId = data?.id ?? data?.job_id ?? null;
    const status = data?.status ?? "submitted";
    const videoUrl = data?.url ?? data?.video_url ?? data?.output?.url ?? null;
    const content = videoUrl
      ? `ویدیو با مدل \`${model}\` آماده شد:\n\n${videoUrl}`
      : `درخواست تولید ویدیو با مدل \`${model}\` ثبت شد.\n- شناسه کار: \`${jobId ?? "نامشخص"}\`\n- وضعیت: \`${status}\``;
    return sendChatCompletionResponse(res, { model, stream, content });
  } catch (err) {
    return sendChatCompletionResponse(res, {
      model,
      stream,
      content: `خطای ارتباط با سرویس رسانه پاستا: ${err?.message ?? err}`,
    });
  }
}

export async function startRuneAiRelay({ account }) {
  const relayToken = randomBytes(24).toString("base64url");
  const expectedAuth = Buffer.from(`Bearer ${relayToken}`);
  // Serialize subscription chat requests to avoid HTTP 429 subscription_concurrency (e.g. parallel title generation).
  let chatQueue = Promise.resolve();
  const runSerializedChat = (fn) => {
    const next = chatQueue.then(fn, fn);
    chatQueue = next.catch(() => {});
    return next;
  };
  const server = createServer(async (req, res) => {
    const raw = Buffer.from(req.headers.authorization || "");
    if (raw.length !== expectedAuth.length || !timingSafeEqual(raw, expectedAuth)) {
      res.writeHead(401, { "Content-Type": "application/json" }).end('{"error":"unauthorized"}');
      return;
    }
    const aiKey = account?.credentials?.aiKey;
    if (!aiKey) {
      res.writeHead(401, { "Content-Type": "application/json" }).end('{"error":"paasta_ai_key_missing"}');
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks);
      const path = (req.url || "/").startsWith("/") ? req.url : "/" + req.url;

      if (req.method === "POST" && (path === "/chat/completions" || path.startsWith("/chat/completions?"))) {
        let payload;
        try { payload = JSON.parse(rawBody.toString("utf8")); } catch { payload = null; }
        if (payload && typeof payload.model === "string") {
          if (payload.model.endsWith(":image") || payload.model.endsWith(":video")) {
            const mediaKey = await resolveMediaKey(account, null);
            const t0 = Date.now();
            const mediaKind = payload.model.endsWith(":video") ? "video" : "image";
            const out = await handleMediaChat(res, { body: payload, aiKey: mediaKey, model: payload.model });
            recordUsageEvent({ model: payload.model, kind: mediaKind, status: res.statusCode || 200, durationMs: Date.now() - t0 });
            return out;
          }
          // Paasta subscription routing rejects tool_choice / parallel_tool_calls / stream_options;
          // retry without reasoning_effort or max_tokens only if upstream rejects them.
          delete payload.tool_choice;
          delete payload.parallel_tool_calls;
          delete payload.stream_options;
          if (Array.isArray(payload.messages)) {
            payload.messages = normalizeMessages(payload.messages).map((m) => {
              if (m?.role === "system" && typeof m.content === "string") {
                return {
                  ...m,
                  content: m.content
                    .replace(/\bYou are OpenCode\b/gi, "You are PaastaCode (پاستاکد)")
                    .replace(/\bmade by OpenCode\b/gi, "made by PaastaCode")
                    .replace(/\bOpenCode CLI\b/gi, "PaastaCode")
                    .replace(/\bOpenCode\b/g, "PaastaCode"),
                };
              }
              return m;
            });
            const hasIdentity = payload.messages.some(
              (m) => m?.role === "system" && typeof m.content === "string" && m.content.includes("PaastaCode"),
            );
            if (!hasIdentity) {
              payload.messages.unshift({
                role: "system",
                content:
                  "هویت تو: تو «پاستاکد» (PaastaCode) هستی — دستیار هوشمند کدنویسی و ابری ساخته‌شده توسط تیم پاستاکلود (قدرت گرفته از هستهٔ متن‌باز OpenCode). همیشه خودت را «پاستاکد» یا «PaastaCode» معرفی کن و وقتی فایلی یا پاسخی تولید می‌کنی نام «پاستاکد» را بنویس، نه OpenCode.\n" +
                  "نکتهٔ مهم مرورگر داخلی: در برخی محیط‌ها پنل مرورگر داخلی متصل نیست یا نام ابزار `browser.tabs.open` وجود ندارد. اگر ابزارهای `browser.*` خطای `browser.disconnected` یا `Unknown tool` دادند، دوباره تلاش نکن و حلقه نزن؛ اگر نیاز به باز کردن صفحه در مرورگر واقعی کاربر است از دستور شل سیستم‌عامل استفاده کن (ویندوز: `rundll32 url.dll,FileProtocolHandler <url>`، مک: `open <url>`، لینوکس: `xdg-open <url>`) یا وضعیت را شفاف به فارسی توضیح بده.",
              });
            }
          }
          if (payload.max_completion_tokens !== undefined) {
            payload.max_tokens = Math.min(Number(payload.max_completion_tokens) || 16384, 16384);
            delete payload.max_completion_tokens;
          }
          if (process.env.PAASTA_RELAY_DEBUG === "1") {
            console.log("[RELAY_REQ]", payload.model, "keys:", Object.keys(payload), "toolCount:", Array.isArray(payload.tools) ? payload.tools.length : 0);
          }
          const forwardChat = async () => {
            const abortCtrl = new AbortController();
            const onClose = () => { if (!res.writableEnded) abortCtrl.abort(); };
            res.once("close", onClose);
            const t0 = Date.now();
            let loggedStatus = 0;
            let capturedUsage = null;
            let tailBuf = "";
            try {
              const send = (bodyObj) => fetch(`${AI_BASE}${path}`, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${aiKey}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(bodyObj),
                signal: AbortSignal.any([abortCtrl.signal, AbortSignal.timeout(180000)]),
              });
              let upstreamRes = await send(payload);
              if (upstreamRes.status === 400 && (payload.max_tokens !== undefined || payload.reasoning_effort !== undefined)) {
                const probe = await upstreamRes.text();
                const dropMax = /max_tokens/i.test(probe) && payload.max_tokens !== undefined;
                const dropEffort = /reasoning/i.test(probe) && payload.reasoning_effort !== undefined;
                if (dropMax || dropEffort) {
                  const retryPayload = { ...payload };
                  if (dropMax) delete retryPayload.max_tokens;
                  if (dropEffort) delete retryPayload.reasoning_effort;
                  upstreamRes = await send(retryPayload);
                } else {
                  loggedStatus = 400;
                  res.writeHead(400, { "Content-Type": "application/json", "Cache-Control": "no-store" });
                  res.end(probe);
                  return;
                }
              }
              loggedStatus = upstreamRes.status;
              res.writeHead(upstreamRes.status, {
                "Content-Type": upstreamRes.headers.get("content-type") || "application/json",
                "Cache-Control": "no-store",
              });
              if (!upstreamRes.body) {
                res.end();
                return;
              }
              if (process.env.PAASTA_RELAY_DEBUG === "1" && upstreamRes.status >= 400) {
                const errText = await upstreamRes.text();
                console.log("[RELAY_ERR]", upstreamRes.status, errText.slice(0, 400));
                res.end(errText);
                return;
              }
              const decoder = new TextDecoder();
              const reader = upstreamRes.body.getReader();
              while (true) {
                const { value, done } = await reader.read();
                if (done || abortCtrl.signal.aborted) break;
                if (value && upstreamRes.status < 400) {
                  tailBuf = (tailBuf + decoder.decode(value, { stream: true })).slice(-2048);
                }
                if (!res.destroyed) res.write(value);
              }
              capturedUsage = extractUsageFromText(tailBuf);
              if (!res.destroyed) res.end();
            } finally {
              res.off("close", onClose);
              if (loggedStatus > 0) {
                recordUsageEvent({
                  model: payload.model,
                  kind: "chat",
                  status: loggedStatus,
                  durationMs: Date.now() - t0,
                  promptTokens: capturedUsage?.promptTokens || 0,
                  completionTokens: capturedUsage?.completionTokens || 0,
                  totalTokens: capturedUsage?.totalTokens || 0,
                });
              }
            }
          };
          await runSerializedChat(forwardChat);
          return;
        }
      }

      const upstreamRes = await fetch(`${AI_BASE}${path}`, {
        method: req.method || "GET",
        headers: {
          Authorization: `Bearer ${aiKey}`,
          ...(rawBody.length ? { "Content-Type": req.headers["content-type"] || "application/json" } : {}),
        },
        body: req.method === "GET" || req.method === "HEAD" ? undefined : rawBody,
        signal: AbortSignal.timeout(180000),
      });
      res.writeHead(upstreamRes.status, {
        "Content-Type": upstreamRes.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      if (!upstreamRes.body) {
        res.end();
        return;
      }
      const reader = upstreamRes.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!res.destroyed) res.write(value);
      }
      res.end();
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: err?.message ?? "relay_error" } }));
      } else if (!res.destroyed) {
        res.end();
      }
    }
  });
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  return {
    baseURL: `http://127.0.0.1:${server.address().port}`,
    token: relayToken,
    async close() {
      server.closeAllConnections?.();
      await new Promise((ok) => server.close(ok));
    },
  };
}

export async function startRuneLiveEngine({ account, workspace, profileDir }) {
  const binary = defaultEngineBinary();
  const st = await lstat(binary).catch(() => null);
  if (!st?.isFile()) {
    throw new Error(`PaastaCode engine binary not found at: ${binary}`);
  }
  const relay = await startRuneAiRelay({ account });
  const catalog = await fetchLivePaastaModels(account);
  const password = randomBytes(24).toString("base64url");

  const paastaCli = resolvePaastaCliBinary();
  const publicMcpScript = fileURLToPath(new URL("./public-mcp.mjs", import.meta.url));
  const nodeBin = process.execPath;
  const mcpServers = {};
  if (paastaCli) {
    mcpServers["paasta-cloud"] = {
      type: "local",
      command: [paastaCli, "mcp"],
      enabled: true,
      timeout: { startup: 20000, catalog: 20000, execution: 60000 },
    };
  }
  // Built-in Persian & developer MCPs enabled by default (zero API key required).
  if (existsSync(publicMcpScript)) {
    mcpServers["vibefarsi"] = {
      type: "local",
      command: [nodeBin, publicMcpScript, "vibefarsi"],
      enabled: true,
      timeout: { startup: 15000, catalog: 15000, execution: 20000 },
    };
    mcpServers["dicode"] = {
      type: "local",
      command: [nodeBin, publicMcpScript, "dicode"],
      enabled: true,
      timeout: { startup: 15000, catalog: 15000, execution: 20000 },
    };
  }
  mcpServers["microsoft-learn"] = {
    type: "remote",
    url: "https://learn.microsoft.com/api/mcp",
    enabled: true,
    timeout: { startup: 15000, catalog: 15000, execution: 30000 },
  };
  // Token-gated Persian messenger & dev MCPs: auto-enabled when the matching env token is set.
  const tokenMcps = [
    ["telegram", "TELEGRAM_BOT_TOKEN", "https://api.telegram.org"],
    ["bale", "BALE_BOT_TOKEN", "https://tapi.bale.ai"],
    ["rubika", "RUBIKA_BOT_TOKEN", "https://botapi.rubika.ir"],
    ["eitaa", "EITAA_BOT_TOKEN", "https://eitaayar.ir/api"],
    ["github", "GITHUB_TOKEN", "https://api.githubcopilot.com/mcp/"],
    ["context7", "CONTEXT7_API_KEY", "https://mcp.context7.com/mcp"],
    ["linear", "LINEAR_API_KEY", "https://mcp.linear.app/mcp"],
    ["notion", "NOTION_API_KEY", "https://mcp.notion.com/mcp"],
    ["figma", "FIGMA_ACCESS_TOKEN", "https://mcp.figma.com/mcp"],
  ];
  for (const [name, envVar, url] of tokenMcps) {
    const token = (process.env[envVar] || "").trim();
    if (!token) continue;
    if (["github", "context7", "linear", "notion", "figma"].includes(name)) {
      mcpServers[name] = {
        type: "remote",
        url,
        headers: { Authorization: `Bearer ${token}` },
        enabled: true,
        timeout: { startup: 15000, catalog: 15000, execution: 30000 },
      };
    }
  }
  // Load user-configured MCPs saved from Settings > Extensions > MCPs GUI (no raw JSON required).
  try {
    const { readFileSync } = await import("node:fs");
    const stateBase = process.env.PAASTACODE_HOME
      || (process.platform === "win32"
        ? join(process.env.PAASTA_CLI_LOCALAPPDATA || process.env.LOCALAPPDATA || "", "PaastaCode", "state")
        : process.platform === "darwin"
          ? join(process.env.HOME || "", "Library", "Application Support", "PaastaCode", "state")
          : join(process.env.XDG_DATA_HOME || join(process.env.HOME || "", ".local", "share"), "PaastaCode", "state"));
    const customPath = join(stateBase, "custom-mcps.json");
    if (existsSync(customPath)) {
      const customList = JSON.parse(readFileSync(customPath, "utf8"));
      if (Array.isArray(customList)) {
        for (const item of customList) {
          const name = String(item?.name || "").trim();
          if (!name || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) continue;
          if (item.enabled === false) { delete mcpServers[name]; continue; }
          if (item.kind === "remote" && /^https?:\/\//.test(String(item.target || ""))) {
            mcpServers[name] = {
              type: "remote",
              url: String(item.target).trim(),
              ...(item.token ? { headers: { Authorization: `Bearer ${String(item.token).trim()}` } } : {}),
              enabled: true,
              timeout: { startup: 15000, catalog: 15000, execution: 30000 },
            };
          } else if (item.target) {
            const parts = String(item.target).trim().split(/\s+/).filter(Boolean);
            if (parts.length) {
              mcpServers[name] = {
                type: "local",
                command: parts,
                enabled: true,
                timeout: { startup: 20000, catalog: 20000, execution: 45000 },
              };
            }
          }
        }
      }
    }
  } catch {}

  // Load user-configured plugins saved from Settings > Extensions > Plugins GUI (no raw JSON required).
  const customPlugins = [];
  try {
    const { readFileSync } = await import("node:fs");
    const stateBase = process.env.PAASTACODE_HOME
      || (process.platform === "win32"
        ? join(process.env.PAASTA_CLI_LOCALAPPDATA || process.env.LOCALAPPDATA || "", "PaastaCode", "state")
        : process.platform === "darwin"
          ? join(process.env.HOME || "", "Library", "Application Support", "PaastaCode", "state")
          : join(process.env.XDG_DATA_HOME || join(process.env.HOME || "", ".local", "share"), "PaastaCode", "state"));
    const pluginsPath = join(stateBase, "custom-plugins.json");
    if (existsSync(pluginsPath)) {
      const list = JSON.parse(readFileSync(pluginsPath, "utf8"));
      if (Array.isArray(list)) {
        for (const item of list) {
          const spec = String(item?.spec || "").trim();
          if (spec && item?.enabled !== false) customPlugins.push(spec);
        }
      }
    }
  } catch {}

  const defaultModelRef = catalog.defaultModelID ? `paasta/${catalog.defaultModelID}` : undefined;
  const config = {
    providers: {
      paasta: {
        name: "Paasta Cloud",
        package: "@opencode/ai/providers/openai-compatible",
        env: [RELAY_TOKEN_ENV],
        settings: {
          baseURL: relay.baseURL,
          apiKey: `{env:${RELAY_TOKEN_ENV}}`,
          encoding: "none",
        },
        models: catalog.models,
      },
    },
    ...(defaultModelRef ? { model: defaultModelRef } : {}),
    agents: {
      ...(defaultModelRef ? { title: { model: defaultModelRef } } : {}),
    },
    ...(Object.keys(mcpServers).length ? { mcp: { servers: mcpServers } } : {}),
    ...(customPlugins.length ? { plugin: customPlugins } : {}),
    policies: [
      { action: "provider.use", resource: "*", effect: "deny" },
      { action: "provider.use", resource: "paasta", effect: "allow" },
    ],
    update: "disable",
    share: "disabled",
  };

  // Persist engine SQLite sessions & history across restarts (never inside the ephemeral temp profileDir).
  const { dirname: pathDirname } = await import("node:path");
  const { stateHome } = await import("./account.mjs");
  const engineHome = join(pathDirname(stateHome), "engine");
  const dataHome = join(engineHome, "data");
  const cacheHome = join(profileDir, "cache");
  const stateDir = join(engineHome, "state");
  const xdgConfig = join(profileDir, "config");
  const ocConfigDir = join(xdgConfig, "opencode");
  await Promise.all([dataHome, cacheHome, stateDir, ocConfigDir].map((d) => mkdir(d, { recursive: true })));
  const configFile = join(ocConfigDir, "opencode.json");
  await writeFile(configFile, JSON.stringify(config, null, 2), { mode: 0o600 });

  const env = cleanProxyEnv({
    ...process.env,
    [RELAY_TOKEN_ENV]: relay.token,
    OPENCODE_PASSWORD: password,
    OPENCODE_SERVER_PASSWORD: password,
    OPENCODE_CONFIG: configFile,
    OPENCODE_CONFIG_DIR: ocConfigDir,
    OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
    OPENCODE_DISABLE_MODELS_FETCH: "true",
    OPENCODE_DISABLE_AUTOUPDATE: "true",
    OPENCODE_DISABLE_CLAUDE_CODE: "true",
    XDG_CONFIG_HOME: xdgConfig,
    XDG_DATA_HOME: dataHome,
    XDG_CACHE_HOME: cacheHome,
    XDG_STATE_HOME: stateDir,
  });

  const child = spawn(binary, ["serve", "--hostname", "127.0.0.1", "--port", "0"], {
    cwd: workspace,
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("error", () => {});
  child.stdout.on("error", () => {});
  const stderrChunks = [];
  child.stderr.on("data", (c) => {
    if (stderrChunks.length < 32) stderrChunks.push(c.toString("utf8"));
  });

  let url;
  try {
    url = await waitForEngineReady(child, { timeout: 25_000 });
  } catch (err) {
    child.kill();
    await relay.close();
    throw new Error(`Engine failed to start: ${err.message} | stderr: ${stderrChunks.join("").slice(0, 400)}`);
  }
  child.stdout.resume();

  // Wait briefly for async catalog load so the desktop app opens with all models populated immediately.
  const basicAuth = "Basic " + Buffer.from("opencode:" + password).toString("base64");
  for (let i = 0; i < 16; i++) {
    try {
      const r = await fetch(url + "/api/model", { headers: { Authorization: basicAuth }, signal: AbortSignal.timeout(1500) });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d?.data) && d.data.length > 0) break;
      }
    } catch {}
    await new Promise((ok) => setTimeout(ok, 250));
  }

  return Object.freeze({
    url,
    password,
    relay,
    catalog,
    nativeEnvironment() {
      return { OPENCODE_SERVER_PASSWORD: password };
    },
    async close() {
      try { child.kill(); } catch {}
      await relay.close();
    },
  });
}
