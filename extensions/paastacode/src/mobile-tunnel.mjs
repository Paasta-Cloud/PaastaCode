import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

const vendor = new URL("../vendor/mobile-tunnel.mjs", import.meta.url);
const defaultRelay = "https://opentunnel.xyz";

export class MobileRelayError extends Error {}

export function mobileRelayConfig(stateDirectory, configuredRelay = process.env.OPENTUNNEL_API || defaultRelay) {
  const api = URL.parse(configuredRelay);
  if (!api || api.protocol !== "https:" || api.username || api.password || api.pathname !== "/" || api.search || api.hash) {
    throw new MobileRelayError("The remote pairing relay needs a valid HTTPS address.");
  }
  // OpenTunnel profiles store tokens and private keys for a particular relay.
  const directory = api.origin === defaultRelay ? stateDirectory
    : join(stateDirectory, "mobile-relays", createHash("sha256").update(api.origin).digest("hex"));
  return {api: api.origin, directory};
}

export async function openMobileTunnel({port, stateDirectory, profile, signal}) {
  const {api, directory} = mobileRelayConfig(stateDirectory);
  const healthSignal = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
  let health;
  try {
    health = await fetch(new URL("/health", api), {signal: healthSignal, redirect: "error", cache: "no-store"});
  } catch {
    signal.throwIfAborted();
    throw new MobileRelayError("PaastaCode cannot reach the remote pairing relay. Try again or pair over Wi-Fi.");
  }
  await health.body?.cancel();
  if (!health.ok) throw new MobileRelayError("The remote pairing relay is unavailable. Try again or pair over Wi-Fi.");

  const {create, OpenTunnelStorage} = await (existsSync(vendor) ? import(vendor.href) : import("@opentunnel/client"));
  const client = create({api, store: OpenTunnelStorage.xdg({env: {XDG_DATA_HOME: directory}})});
  const route = "paasta-" + randomBytes(10).toString("hex");
  // Forward cancellation during setup. After attach, close the SDK scope explicitly
  // so its abort listener cannot run concurrently with disposal.
  const setup = new AbortController();
  const cancelSetup = () => setup.abort(signal.reason);
  if (signal.aborted) cancelSetup();
  else signal.addEventListener("abort", cancelSetup, {once: true});
  try {
    const connection = await client.tunnel.connect({
      profile,
      routes: {[route]: "127.0.0.1:" + port},
      onRouteConflict: "fail",
      signal: setup.signal,
    });
    const closed = connection.closed;
    let closing;
    const close = () => closing ??= (async () => {
      try { await connection.close(); }
      finally {
        await closed.catch(() => {});
        await client.dispose();
      }
    })();
    return {origin: connection.urls[route], closed, close};
  } catch (error) {
    await client.dispose();
    throw error;
  } finally {
    signal.removeEventListener("abort", cancelSetup);
  }
}
