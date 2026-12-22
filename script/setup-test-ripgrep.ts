import { createHash } from "node:crypto"
import { appendFile, mkdir, mkdtemp, stat } from "node:fs/promises"
import path from "node:path"
import { extraction, PLATFORM, VERSION } from "../packages/core/src/ripgrep/release"

// Fetch tools before the unit-test preload prohibits network access. The isolated
// test homes can then use the same verified executable through PATH.
const root = process.env.OPENCODE_TEST_TOOLS_DIR ?? process.env.RUNNER_TEMP
if (!root) throw new Error("Set OPENCODE_TEST_TOOLS_DIR or RUNNER_TEMP for test tools")
const config = Object.entries(PLATFORM).find(([key]) => key === `${process.arch}-${process.platform}`)?.[1]
if (!config) throw new Error(`Unsupported ripgrep test host: ${process.platform}/${process.arch}`)
await mkdir(root, { recursive: true })
const directory = await mkdtemp(path.join(root, "opencode-ripgrep-"))
const filename = `ripgrep-${VERSION}-${config.platform}.${config.extension}`
const response = await fetch(`https://github.com/BurntSushi/ripgrep/releases/download/${VERSION}/${filename}`)
if (!response.ok) throw new Error(`ripgrep download failed: HTTP ${response.status}`)
const bytes = new Uint8Array(await response.arrayBuffer())
if (createHash("sha256").update(bytes).digest("hex") !== config.sha256) throw new Error("ripgrep checksum mismatch")
const archive = path.join(directory, filename)
await Bun.write(archive, bytes)
const command = extraction(archive, directory, config.extension)
const result = Bun.spawnSync([command.command, ...command.args], { cwd: directory, stdout: "inherit", stderr: "inherit" })
if (result.exitCode !== 0) throw new Error("ripgrep extraction failed")
const bin = path.join(directory, `ripgrep-${VERSION}-${config.platform}`)
if (!(await stat(path.join(bin, process.platform === "win32" ? "rg.exe" : "rg"))).isFile()) {
  throw new Error("ripgrep executable missing from archive")
}
if (process.env.GITHUB_PATH) await appendFile(process.env.GITHUB_PATH, bin + "\n")
console.log(bin)
