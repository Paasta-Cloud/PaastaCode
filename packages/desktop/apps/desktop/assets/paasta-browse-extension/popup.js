const dotEl = document.getElementById("dot");
const statusEl = document.getElementById("status");
const portEl = document.getElementById("port");
const tokenEl = document.getElementById("token");
const msgEl = document.getElementById("msg");
const connectBtn = document.getElementById("connect");
const disconnectBtn = document.getElementById("disconnect");
const lendBtn = document.getElementById("lend");
const contBtn = document.getElementById("cont");

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
}

function render(state) {
  const connected = Boolean(state && state.connected);
  dotEl.classList.toggle("ok", connected);
  statusEl.textContent = connected ? "متصل" : state && state.connecting ? "در حال اتصال..." : "قطع";
  if (state && state.port) portEl.value = String(state.port);
  if (state && typeof state.token === "string") tokenEl.value = state.token;
  disconnectBtn.disabled = !connected;
  contBtn.disabled = !(state && state.handoffPending);
  if (state && state.lastError && !connected) msgEl.textContent = state.lastError;
}

async function refresh() {
  const res = await send({ type: "status" });
  if (res && res.state) render(res.state);
}

connectBtn.addEventListener("click", async () => {
  msgEl.textContent = "در حال اتصال به پاستاکد...";
  const res = await send({
    type: "connect",
    port: Number(portEl.value) || 18792,
    token: tokenEl.value || "",
  });
  if (res && res.state) render(res.state);
});

disconnectBtn.addEventListener("click", async () => {
  const res = await send({ type: "disconnect" });
  if (res && res.state) render(res.state);
  msgEl.textContent = "اتصال قطع شد.";
});

lendBtn.addEventListener("click", async () => {
  const res = await send({ type: "lendActiveTab" });
  if (res && res.ok) {
    msgEl.textContent = `تب فعلی برای ایجنت پاستاکد ثبت شد${res.title ? `: ${res.title}` : ""}.`;
  } else {
    msgEl.textContent = (res && res.error) || "خطا در ثبت تب فعلی.";
  }
});

contBtn.addEventListener("click", async () => {
  await send({ type: "continueHandoff" });
  msgEl.textContent = "کنترل به ایجنت بازگردانده شد.";
  refresh();
});

refresh();
setInterval(refresh, 1500);
