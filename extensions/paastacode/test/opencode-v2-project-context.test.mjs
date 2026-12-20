import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp,realpath,mkdir,writeFile,link,unlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {requestedV2ProjectContext,v2ProjectContext} from "../src/opencode-v2-project-context.mjs";

test("saved notes require an explicit current request and do not release sensitive or stale bytes",async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-context-notes-"))),directory=join(root,"notes");
 await mkdir(directory);const path=join(directory,"PROJECT.md");
 assert.equal(requestedV2ProjectContext("explain /project-context"),false);
 assert.equal(requestedV2ProjectContext('> /project-context'),false);
 assert.equal(requestedV2ProjectContext("/project-context summarize"),true);
 const ordinary="Use the local fixture only.";await writeFile(path,ordinary);
 const notes={path,directory,read:async()=>({content:ordinary})};
 assert.equal((await v2ProjectContext(notes)).code,"project-context-unavailable");
 assert.deepEqual(await v2ProjectContext(notes,{live:()=>true}),{code:"project-context-ok",source:"user-selected-project-notes",notes:ordinary});
 assert.equal((await v2ProjectContext({...notes,read:async()=>({content:"API_key=syntheticCredential1245"})},{live:()=>true})).code,"project-context-sensitive");
 assert.equal((await v2ProjectContext({...notes,read:async()=>({content:"آ".repeat(4000)})},{live:()=>true})).code,"project-context-too-large");
 let live=true;
 assert.equal((await v2ProjectContext({...notes,read:async()=>{live=false;return {content:ordinary};}},{live:()=>live})).code,"project-context-unavailable");
 assert.equal((await v2ProjectContext({...notes,read:async()=>{await writeFile(path,ordinary+" changed");return {content:ordinary};}},{live:()=>true})).code,"project-context-unavailable");
 await link(path,join(root,"linked.md"));
 assert.equal((await v2ProjectContext(notes,{live:()=>true})).code,"project-context-unavailable");
 await unlink(join(root,"linked.md"));
});
