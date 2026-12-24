import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";

const vendor = new URL("../vendor/mobile-tunnel.mjs", import.meta.url);

export async function openMobileTunnel({port, stateDirectory, profile, signal}) {
  const {create, OpenTunnelStorage} = await (existsSync(vendor) ? import(vendor.href) : import("@opentunnel/client"));
  const client = create({store: OpenTunnelStorage.xdg({env: {XDG_DATA_HOME: stateDirectory}})});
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
