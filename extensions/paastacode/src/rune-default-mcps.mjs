import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

const PROXY_VARS = [
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY",
  "http_proxy", "https_proxy", "all_proxy",
  "NO_PROXY", "no_proxy",
];

export function cleanProxyEnv(base = process.env) {
  const env = { ...base };
  for (const key of PROXY_VARS) delete env[key];
  return env;
}

export function resolvePaastaCliBinary() {
  const fromEnv = process.env.PAASTA_CLI_BIN;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const home = process.env.PAASTA_CLI_HOME || process.env.USERPROFILE || process.env.HOME || homedir();
  const exe = process.platform === "win32" ? "paasta.exe" : "paasta";
  const local = join(home, ".paasta", "bin", exe);
  if (existsSync(local)) return local;
  return exe;
}

function probeJsonRpc(bin, args, timeoutMs = 4500) {
  return new Promise((resolve) => {
    let settled = false;
    let buf = "";
    let child;
    const done = (ok, extra = {}) => {
      if (settled) return;
      settled = true;
      try { child?.kill(); } catch {}
      resolve({ ok, ...extra });
    };
    const timer = setTimeout(() => done(false, { error: "timeout" }), timeoutMs);
    timer.unref?.();
    try {
      child = spawn(bin, args, {
        stdio: ["pipe", "pipe", "ignore"],
        env: cleanProxyEnv(),
        windowsHide: true,
      });
    } catch (err) {
      clearTimeout(timer);
      return done(false, { error: String(err?.message || err) });
    }
    child.on("error", (err) => {
      clearTimeout(timer);
      done(false, { error: String(err?.message || err) });
    });
    child.stdout.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed);
          if (msg.id === 1 && msg.result) {
            child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
            child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n");
          } else if (msg.id === 2 && msg.result) {
            clearTimeout(timer);
            const tools = Array.isArray(msg.result.tools) ? msg.result.tools.map((t) => t?.name).filter(Boolean) : [];
            done(true, { tools });
          } else if (msg.error) {
            clearTimeout(timer);
            done(false, { error: msg.error.message || "mcp_error" });
          }
        } catch {}
      }
    });
    try {
      child.stdin.write(JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "paastacode", version: "0.2.0-beta.27" },
        },
      }) + "\n");
    } catch (err) {
      clearTimeout(timer);
      done(false, { error: String(err?.message || err) });
    }
  });
}

function checkCommandExists(bin, args = ["--version"]) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 2500);
    timer.unref?.();
    try {
      const child = spawn(bin, args, { stdio: "ignore", windowsHide: true });
      child.on("error", () => { clearTimeout(timer); finish(false); });
      child.on("exit", (code) => { clearTimeout(timer); finish(code === 0); });
    } catch {
      clearTimeout(timer);
      finish(false);
    }
  });
}

const DEFAULT_SERVERS = [
  { name: "paasta-cloud", kind: "cli", label: "Paasta Cloud", defaultEnabled: true, description: "مدیریت ابری، دیپلوی، لاگ و صورتحساب پاستاکلود (۱۱ ابزار زنده)" },
  { name: "filesystem", kind: "builtin", label: "Filesystem", defaultEnabled: true, description: "فهرست و خواندن محدود فایل‌های فضای کار همین پروژه" },
  { name: "git", kind: "git", label: "Git", defaultEnabled: true, description: "وضعیت و تاریخچهٔ فقط‌خواندنی مخزن محلی" },
  { name: "microsoft-learn", kind: "remote", url: "https://learn.microsoft.com/api/mcp", defaultEnabled: true, description: "مستندات رسمی Microsoft و Azure بدون نیاز به کلید" },
  { name: "firecrawl-search", kind: "remote", defaultEnabled: true, description: "جست‌وجوی عمومی وب و مستندات فنی" },
  { name: "context7", kind: "oauth", url: "https://mcp.context7.com/mcp/oauth", defaultEnabled: false, integrationID: "context7", description: "مستندات به‌روز کتابخانه‌ها (نیاز به ورود)" },
  { name: "github", kind: "oauth", url: "https://api.githubcopilot.com/mcp/readonly", defaultEnabled: false, integrationID: "github", description: "مخازن، PR و Issueهای گیت‌هاب (نیاز به توکن فقط‌خواندنی)" },
  { name: "figma", kind: "oauth", url: "https://mcp.figma.com/mcp", defaultEnabled: false, integrationID: "figma", description: "خواندن طرح‌ها و کامپوننت‌های Figma" },
  { name: "linear", kind: "oauth", url: "https://mcp.linear.app/mcp", defaultEnabled: false, integrationID: "linear", description: "مدیریت کارها و Issueهای Linear" },
  { name: "notion", kind: "oauth", url: "https://mcp.notion.com/mcp", defaultEnabled: false, integrationID: "notion", description: "جست‌وجو در صفحات و مستندات Notion" },
];

export function createRuneDefaultMcpRegistry() {
  const overrides = new Map();
  let cache = { at: 0, paasta: null, gitOk: null };

  async function probe() {
    if (Date.now() - cache.at < 60_000 && cache.paasta !== null && cache.gitOk !== null) {
      return cache;
    }
    const [paasta, gitOk] = await Promise.all([
      probeJsonRpc(resolvePaastaCliBinary(), ["mcp"]),
      checkCommandExists("git", ["--version"]),
    ]);
    cache = { at: Date.now(), paasta, gitOk };
    return cache;
  }

  return Object.freeze({
    async list() {
      const state = await probe();
      return DEFAULT_SERVERS.map((entry) => {
        const enabled = overrides.has(entry.name) ? overrides.get(entry.name) : entry.defaultEnabled;
        if (!enabled) {
          return {
            name: entry.name,
            status: { status: "disabled" },
            ...(entry.integrationID ? { integrationID: entry.integrationID } : {}),
          };
        }
        if (entry.kind === "cli") {
          return state.paasta.ok
            ? { name: entry.name, status: { status: "connected" }, toolCount: state.paasta.tools?.length ?? 0 }
            : { name: entry.name, status: { status: "failed", error: `Paasta CLI MCP در دسترس نیست (${state.paasta.error || "paasta mcp"})` } };
        }
        if (entry.kind === "git") {
          return state.gitOk
            ? { name: entry.name, status: { status: "connected" } }
            : { name: entry.name, status: { status: "failed", error: "git روی سیستم نصب یا در PATH پیدا نشد." } };
        }
        if (entry.kind === "oauth") {
          return {
            name: entry.name,
            status: { status: "needs_auth", error: "برای فعال‌سازی، احراز هویت یا توکن سرویس را متصل کنید." },
            ...(entry.integrationID ? { integrationID: entry.integrationID } : {}),
          };
        }
        return { name: entry.name, status: { status: "connected" } };
      });
    },
    toggle(name, enabled) {
      if (!DEFAULT_SERVERS.some((s) => s.name === name)) return false;
      overrides.set(name, Boolean(enabled));
      return true;
    },
    async probeNow() {
      cache.at = 0;
      return probe();
    },
    definitions() {
      return DEFAULT_SERVERS;
    },
  });
}

export function defaultMcpClientConfig() {
  const paastaBin = resolvePaastaCliBinary();
  return {
    mcpServers: {
      paasta: {
        command: paastaBin,
        args: ["mcp"],
      },
      "microsoft-learn": {
        url: "https://learn.microsoft.com/api/mcp",
      },
      filesystem: {
        type: "builtin",
      },
      git: {
        type: "builtin",
      },
      "firecrawl-search": {
        type: "remote",
      },
    },
  };
}
