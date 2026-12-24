import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";

const vendor = new URL("../vendor/mobile-tunnel.mjs", import.meta.url);

export async function openMobileTunnel({port, stateDirectory, profile, signal}) {
  const {create, OpenTunnelStorage} = await (existsSync(vendor) ? import(vendor.href) : import("@opentunnel/client"));
  const client = create({store: OpenTunnelStorage.xdg({env: {XDG_DATA_HOME: stateDirectory}})});
  const route = "paasta-" + randomBytes(10).toString("hex");
  try {
    const connection = await client.tunnel.connect({
      profile,
      routes: {[route]: "127.0.0.1:" + port},
      onRouteConflict: "fail",
      signal,
    });
    return {origin: connection.urls[route], closed: connection.closed, close: () => client.dispose()};
  } catch (error) {
    await client.dispose();
    throw error;
  }
}
