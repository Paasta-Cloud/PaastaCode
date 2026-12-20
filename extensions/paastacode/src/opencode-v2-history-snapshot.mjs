import {createReadStream} from "node:fs";
import {lstat,mkdtemp,realpath,unlink,rmdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {isAbsolute,join} from "node:path";

const FILE = "opencode-v1-snapshot.db";
const LEGACY_TABLES = new Set(["session","message","part"]);

function validateV1(db) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('session','message','part')").all();
  if (tables.length !== LEGACY_TABLES.size || tables.some(row => !LEGACY_TABLES.has(row.name))) {
    throw new Error("Source is not an OpenCode V1 history database.");
  }
}

async function digest(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

// Capture a coherent SQLite snapshot (including commits still in the WAL).
// The caller chooses a verified local profile and a private existing backup
// directory. This does not start the engine, import, or change profile files.
export async function createOpenCodeV1HistorySnapshot({sourcePath,snapshotRoot} = {}) {
  if (typeof sourcePath !== "string" || !isAbsolute(sourcePath) ||
      typeof snapshotRoot !== "string" || !isAbsolute(snapshotRoot)) {
    throw new TypeError("Snapshot requires absolute source and destination paths.");
  }
  if (!(await lstat(sourcePath)).isFile() || !(await lstat(snapshotRoot)).isDirectory()) {
    throw new TypeError("Snapshot requires a regular database and an existing destination directory.");
  }
  const [source,root] = await Promise.all([realpath(sourcePath),realpath(snapshotRoot)]);
  const {DatabaseSync,backup} = await import("node:sqlite");
  if (typeof backup !== "function") throw new Error("This Node version does not support online SQLite backup.");

  const sourceDb = new DatabaseSync(source,{readOnly:true,enableDoubleQuotedStringLiterals:false});
  let directory, complete = false;
  try {
    sourceDb.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF");
    validateV1(sourceDb);
    directory = await mkdtemp(join(root,"history-v1-"));
    const snapshotPath = join(directory,FILE);
    await backup(sourceDb,snapshotPath);
    // Standalone image: V1/V2 must not need sidecars for a restored copy.
    const dest = new DatabaseSync(snapshotPath,{enableDoubleQuotedStringLiterals:false});
    try {
      dest.exec("PRAGMA trusted_schema=OFF");
      if (dest.prepare("PRAGMA journal_mode=DELETE").get()?.journal_mode !== "delete")
        throw new Error("History snapshot is not independent of its journal.");
      validateV1(dest);
      const check = dest.prepare("PRAGMA quick_check").all();
      if (check.length !== 1 || check[0]?.quick_check !== "ok")
        throw new Error("History snapshot did not pass SQLite integrity verification.");
    } finally {
      dest.close();
    }
    const sha256 = await digest(snapshotPath);
    complete = true;
    return Object.freeze({directory,snapshotPath,sha256});
  } finally {
    try { sourceDb.close(); }
    finally {
      if (!complete && directory) {
        for (const suffix of ["","-journal","-wal","-shm"]) {
          await unlink(join(directory,FILE+suffix)).catch(() => {});
        }
        await rmdir(directory).catch(() => {});
      }
    }
  }
}
