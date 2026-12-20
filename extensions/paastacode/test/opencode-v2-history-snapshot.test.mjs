import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,readdir,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,basename} from "node:path";
import {createHash} from "node:crypto";
import {createOpenCodeV1HistorySnapshot} from "../src/opencode-v2-history-snapshot.mjs";

async function setup(t) {
  const {DatabaseSync} = await import("node:sqlite");
  const home = await mkdtemp(join(tmpdir(),"paasta-v1-snapshot-test-"));
  const snapshotRoot = join(home,"target"), sourcePath = join(home,"original.db");
  await mkdir(snapshotRoot);
  t.after(() => rm(home,{recursive:true,force:true}));
  return {DatabaseSync,snapshotRoot,sourcePath};
}

test("online history snapshot includes committed WAL data, not uncommitted changes", async t => {
  const {DatabaseSync,snapshotRoot,sourcePath} = await setup(t);
  const writer = new DatabaseSync(sourcePath);
  try {
    writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE session(id TEXT); CREATE TABLE message(id TEXT); CREATE TABLE part(id TEXT); PRAGMA wal_checkpoint(TRUNCATE);");
    writer.exec("INSERT INTO session VALUES ('committed-in-wal'); BEGIN; INSERT INTO session VALUES ('uncommitted');");
    const dbBefore = await readFile(sourcePath);
    const walBefore = await readFile(sourcePath+"-wal");
    assert.ok(walBefore.length > 32);

    const copies = [];
    for (let i=0; i<2; i++) copies.push(await createOpenCodeV1HistorySnapshot({sourcePath,snapshotRoot}));
    assert.notEqual(copies[0].directory,copies[1].directory);
    for (const {directory,snapshotPath,sha256} of copies) {
      assert.deepEqual(await readdir(directory),[basename(snapshotPath)]);
      assert.equal(createHash("sha256").update(await readFile(snapshotPath)).digest("hex"),sha256);
      const checked = new DatabaseSync(snapshotPath,{readOnly:true});
      try {
        assert.equal(checked.prepare("PRAGMA quick_check").get().quick_check,"ok");
        assert.deepEqual(checked.prepare("SELECT id FROM session ORDER BY id").all().map(row=>row.id),["committed-in-wal"]);
      } finally {checked.close();}
    }
    assert.deepEqual(await readFile(sourcePath),dbBefore);
    assert.deepEqual(await readFile(sourcePath+"-wal"),walBefore);
  } finally {writer.close();}
});

test("rejects unknown history schema, corrupt source or path without publishing a snapshot", async t => {
  const {DatabaseSync,snapshotRoot,sourcePath} = await setup(t);
  const unknown = new DatabaseSync(sourcePath);
  unknown.exec("CREATE TABLE sample(id TEXT)");
  unknown.close();
  await assert.rejects(createOpenCodeV1HistorySnapshot({sourcePath,snapshotRoot}),/not an OpenCode V1/);
  await writeFile(sourcePath,Buffer.alloc(4096,65));
  await assert.rejects(createOpenCodeV1HistorySnapshot({sourcePath,snapshotRoot}),/not a database/);
  await assert.rejects(createOpenCodeV1HistorySnapshot({sourcePath:".",snapshotRoot}),/absolute/);
  assert.deepEqual(await readdir(snapshotRoot),[]);
});
