// PaastaCode Browse MV3 background service worker
// Local WebSocket relay (ws://127.0.0.1:<port>) + CDP forwarding via chrome.debugger

const DEFAULT_PORT = 18792;
const TAB_GROUP_TITLE = "PaastaCode";
const ATTACHED_PROTOCOL = "1.3";

let ws = null;
let reconnectTimer = null;
let retryDelayMs = 1500;
let manualDisconnect = false;
let state = {
  connected: false,
  connecting: false,
  port: DEFAULT_PORT,
  token: "",
  lastError: "",
  lentTabId: null,
  handoffPending: false,
};

async function loadSettings() {
  const saved = await chrome.storage.local.get(["port", "token", "lentTabId"]);
  state.port = Number(saved.port) > 0 && Number(saved.port) < 65536 ? Number(saved.port) : DEFAULT_PORT;
  state.token = typeof saved.token === "string" ? saved.token : "";
  state.lentTabId = typeof saved.lentTabId === "number" ? saved.lentTabId : null;
}

function sendJson(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
    return true;
  }
  return false;
}

function scheduleReconnect() {
  if (manualDisconnect || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectRelay();
  }, retryDelayMs);
  retryDelayMs = Math.min(retryDelayMs * 1.5, 15000);
}

function closeRelay(byUser) {
  manualDisconnect = Boolean(byUser);
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    try {
      ws.close();
    } catch (_) {}
    ws = null;
  }
  state.connected = false;
  state.connecting = false;
}

async function connectRelay() {
  await loadSettings();
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  manualDisconnect = false;
  state.connecting = true;
  state.lastError = "";

  const params = new URLSearchParams({ client: "paastacode-browse", v: "0.3.3" });
  if (state.token) params.set("token", state.token);
  const url = `ws://127.0.0.1:${state.port}/extension?${params.toString()}`;

  try {
    ws = new WebSocket(url);
  } catch (err) {
    state.connecting = false;
    state.lastError = String(err && err.message ? err.message : err);
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    state.connected = true;
    state.connecting = false;
    state.lastError = "";
    retryDelayMs = 1500;
    sendJson({
      type: "hello",
      client: "paastacode-browse",
      version: "0.3.3",
      lentTabId: state.lentTabId,
    });
  };

  ws.onmessage = async (event) => {
    let msg;
    try {
      msg = JSON.parse(String(event.data));
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const id = msg.id;
    try {
      const result = await handleRelayCommand(msg);
      if (id !== undefined) sendJson({ id, ok: true, result });
    } catch (err) {
      if (id !== undefined) {
        sendJson({
          id,
          ok: false,
          error: String(err && err.message ? err.message : err),
        });
      }
    }
  };

  ws.onerror = () => {
    state.lastError = "اتصال به رله محلی پاستاکد برقرار نشد.";
  };

  ws.onclose = () => {
    ws = null;
    state.connected = false;
    state.connecting = false;
    scheduleReconnect();
  };
}

async function ensureGroupForTab(tabId) {
  if (!chrome.tabGroups) return;
  const groups = await chrome.tabGroups.query({ title: TAB_GROUP_TITLE });
  let groupId;
  if (groups && groups.length > 0) {
    groupId = groups[0].id;
    await chrome.tabs.group({ groupId, tabIds: [tabId] });
  } else {
    groupId = await chrome.tabs.group({ tabIds: [tabId] });
    await chrome.tabGroups.update(groupId, {
      title: TAB_GROUP_TITLE,
      color: "blue",
      collapsed: true,
    });
  }
}

async function ensureAttached(tabId) {
  try {
    await chrome.debugger.attach({ tabId }, ATTACHED_PROTOCOL);
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    if (!msg.includes("Already attached")) throw err;
  }
}

async function handleRelayCommand(msg) {
  const cmd = msg.method || msg.type;
  const params = msg.params || {};

  if (cmd === "ping") return { pong: true, lentTabId: state.lentTabId };

  if (cmd === "tabs.list") {
    const tabs = await chrome.tabs.query({});
    return tabs.map((t) => ({
      id: t.id,
      title: t.title || "",
      url: t.url || "",
      active: Boolean(t.active),
      lent: t.id === state.lentTabId,
    }));
  }

  if (cmd === "tabs.open") {
    const tab = await chrome.tabs.create({
      url: params.url || "about:blank",
      active: Boolean(params.active),
    });
    if (params.group !== false && tab.id != null) {
      await ensureGroupForTab(tab.id).catch(() => {});
    }
    return { id: tab.id, url: tab.url || params.url || "about:blank" };
  }

  if (cmd === "tabs.close") {
    await chrome.tabs.remove(Number(params.tabId));
    if (state.lentTabId === Number(params.tabId)) {
      state.lentTabId = null;
      await chrome.storage.local.set({ lentTabId: null });
    }
    return { closed: true };
  }

  if (cmd === "tabs.activate") {
    await chrome.tabs.update(Number(params.tabId), { active: true });
    return { active: true };
  }

  if (cmd === "handoff.request") {
    state.handoffPending = true;
    if (params.tabId != null) {
      await chrome.tabs.update(Number(params.tabId), { active: true }).catch(() => {});
    }
    return { pending: true };
  }

  if (cmd === "cdp.attach") {
    await ensureAttached(Number(params.tabId));
    return { attached: true };
  }

  if (cmd === "cdp.detach") {
    await chrome.debugger.detach({ tabId: Number(params.tabId) });
    return { detached: true };
  }

  if (cmd === "cdp.send") {
    const tabId = Number(params.tabId);
    await ensureAttached(tabId);
    return chrome.debugger.sendCommand({ tabId }, String(params.cdpMethod), params.cdpParams || {});
  }

  throw new Error(`دستور ناشناخته: ${String(cmd)}`);
}

chrome.debugger.onEvent.addListener((source, method, params) => {
  sendJson({
    type: "cdp.event",
    tabId: source.tabId,
    method,
    params: params || {},
  });
});

chrome.debugger.onDetach.addListener((source, reason) => {
  sendJson({
    type: "cdp.detached",
    tabId: source.tabId,
    reason,
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (state.lentTabId === tabId) {
    state.lentTabId = null;
    chrome.storage.local.set({ lentTabId: null });
    sendJson({ type: "tab.lent", tabId: null });
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (!msg || typeof msg !== "object") return { ok: false };

    if (msg.type === "status") {
      await loadSettings();
      return { ok: true, state };
    }

    if (msg.type === "connect") {
      const port = Number(msg.port) > 0 && Number(msg.port) < 65536 ? Number(msg.port) : DEFAULT_PORT;
      const token = typeof msg.token === "string" ? msg.token.trim() : "";
      await chrome.storage.local.set({ port, token });
      closeRelay(false);
      await connectRelay();
      return { ok: true, state };
    }

    if (msg.type === "disconnect") {
      closeRelay(true);
      return { ok: true, state };
    }

    if (msg.type === "lendActiveTab") {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || tab.id == null) return { ok: false, error: "تب فعالی پیدا نشد." };
      state.lentTabId = tab.id;
      await chrome.storage.local.set({ lentTabId: tab.id });
      await ensureGroupForTab(tab.id).catch(() => {});
      sendJson({ type: "tab.lent", tabId: tab.id, url: tab.url || "", title: tab.title || "" });
      return { ok: true, tabId: tab.id, title: tab.title || "" };
    }

    if (msg.type === "continueHandoff") {
      state.handoffPending = false;
      sendJson({ type: "handoff.continue", tabId: state.lentTabId });
      return { ok: true };
    }

    return { ok: false, error: "درخواست نامعتبر" };
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  connectRelay();
});
chrome.runtime.onStartup.addListener(() => {
  connectRelay();
});
connectRelay();
