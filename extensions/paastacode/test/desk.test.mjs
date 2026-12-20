import {test} from "node:test"
import assert from "node:assert/strict"
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {files} from "../desktop/desk.cjs"

test("desktop workspace creates text files and preserves concurrent edits",async t=>{
  const root=await mkdtemp(join(tmpdir(),"paasta-desk-"))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const run=await files(root)
  await run("folder","src")
  await run("file","src/main.js")
  await assert.rejects(run("file","src/main.js"))
  assert.deepEqual(await run("find","MAIN"),["src/main.js"])
  assert.deepEqual(await run("list","src"),[{name:"main.js",dir:false}])
  await run("save","src/main.js","const n = 1\r\n","")
  const before=await run("read","src/main.js")
  assert.equal(before,"const n = 1\r\n")
  await writeFile(join(root,"src","main.js"),"external")
  await assert.rejects(run("save","src/main.js","draft",before),/دیسک/)
  assert.equal(await readFile(join(root,"src","main.js"),"utf8"),"external")
  await assert.rejects(run("list",".."))
  await assert.rejects(run("file","../outside.txt"))
  await writeFile(join(root,"binary"),Buffer.from([0,5]))
  await assert.rejects(run("read","binary"),/باینری/)
  assert.equal((await run("git")).repository,false)
})
