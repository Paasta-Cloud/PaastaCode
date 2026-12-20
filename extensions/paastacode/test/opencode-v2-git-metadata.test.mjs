import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,link,realpath,rm} from "node:fs/promises";
import {join,dirname,basename} from "node:path";
import {tmpdir} from "node:os";
import {inspectScopedGitMetadata} from "../src/opencode-v2-git-metadata.mjs";
import {startOpenCodeV2WorkspaceToolBroker,openCodeV2ExtraToolNames,openCodeV2WorkspaceToolTokenEnv,selectOpenCodeV2WorkspaceWireTools} from "../src/opencode-v2-workspace-tools.mjs";
const sessionID="ses_gitFixture";
async function fixture(t){
 const base=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(base,"paasta-git-meta-")));
 t.after(async()=>{
   assert.equal(dirname(workspace),base);assert.match(basename(workspace),/^paasta-git-meta-/);
   await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:120});
 });
 return workspace;
}
test("fixed Git metadata detects branch or detached state without config, remotes, objects or writes",async t=>{
 const workspace=await fixture(t),git=join(workspace,".git"),head=join(git,"HEAD");
 assert.deepEqual(await inspectScopedGitMetadata({workspace}),{code:"git-metadata-not-repository"});
 await mkdir(git);await writeFile(join(git,"config"),"FIXTURE-MUST-NOT-BE-READ-OR-REPORTED");
 await writeFile(head,"ref: refs/heads/project/qa\n");
 assert.deepEqual(await inspectScopedGitMetadata({workspace}),{code:"git-metadata-ok",mode:"branch",branch:"project/qa"});
 assert.equal(await readFile(head,"utf8"),"ref: refs/heads/project/qa\n");
 await writeFile(head,"a".repeat(40)+"\n");
 assert.deepEqual(await inspectScopedGitMetadata({workspace}),{code:"git-metadata-ok",mode:"detached"});
 await writeFile(head,"ref: refs/heads/private/token-value\n");
 assert.deepEqual(await inspectScopedGitMetadata({workspace}),{code:"git-metadata-ok",mode:"branch",branchWithheld:true});
 assert.deepEqual(await inspectScopedGitMetadata({workspace,current:()=>false}),{code:"git-metadata-cancelled"});
});
test("unsupported Git file, oversized HEAD, and linked metadata are never followed",async t=>{
 const workspace=await fixture(t),git=join(workspace,".git"),head=join(git,"HEAD");
 await writeFile(git,"gitdir: ../outside\n");
 assert.deepEqual(await inspectScopedGitMetadata({workspace}),{code:"git-metadata-unsupported"});
 await rm(git);await mkdir(git);await writeFile(head,"x".repeat(513));
 assert.deepEqual(await inspectScopedGitMetadata({workspace}),{code:"git-metadata-unavailable"});
 await rm(head);await writeFile(join(workspace,"other"),"ref: refs/heads/test\n");
 await link(join(workspace,"other"),head);
 assert.deepEqual(await inspectScopedGitMetadata({workspace}),{code:"git-metadata-unavailable"});
});
test("real authenticated MCP broker exposes Git only when enabled and one owned zero-arg scope is live",async t=>{
 const workspace=await fixture(t); await mkdir(join(workspace,".git"));await writeFile(join(workspace,".git","HEAD"),"ref: refs/heads/review\n");
 let on=true;
 const broker=await startOpenCodeV2WorkspaceToolBroker({workspace,extrasEnabled:["gitMetadata"],ownsWorkspace:id=>on&&id===sessionID});
 t.after(async()=>await broker.close());
 const rpc=async(method,params)=>{
   const response=await fetch(broker.configFragment.mcp.servers.paasta_scope.url,{method:"POST",
     headers:{"content-type":"application/json",authorization:"Bearer "+broker.engineEnv[openCodeV2WorkspaceToolTokenEnv]},
     body:JSON.stringify({jsonrpc:"2.0",id:9,method,params})});
   assert.equal(response.status,200);return (await response.json()).result;
 };
 const call=args=>rpc("tools/call",{name:"git_metadata",arguments:args});
 const {tools}=await rpc("tools/list");
 assert.deepEqual(tools.map(item=>item.name),["workspace_read","git_metadata"]);
 const [,tool]=tools;
 assert.deepEqual(tool.inputSchema,{type:"object",additionalProperties:false,required:[],properties:{}});
 const asWire={type:"function",function:{name:openCodeV2ExtraToolNames.gitMetadata,description:tool.description,parameters:tool.inputSchema,strict:false}};
 assert.deepEqual(selectOpenCodeV2WorkspaceWireTools("/chat/completions",[asWire],"none"),[]);
 assert.deepEqual(selectOpenCodeV2WorkspaceWireTools("/chat/completions",[asWire],"gitMetadata"),[asWire]);
 assert.equal((await call({})).isError,true);
 const args={expires:Date.now()+10000,extra:{mode:"gitMetadata",run:signal=>inspectScopedGitMetadata({workspace,current:()=>on,signal})}};
 await assert.rejects(broker.begin({...args,sessionID:"ses_foreign"}));
 const lease=await broker.begin({...args,sessionID});
 assert.equal((await call({path:".." })).isError,true);
 const exact=(await call({})).content[0].text;
 assert.deepEqual(JSON.parse(exact),{code:"git-metadata-ok",mode:"branch",branch:"review"});
 assert.equal(lease.acceptsResult({},exact),true);assert.equal(lease.acceptsResult({},exact+" "),false);
 assert.deepEqual(JSON.parse((await call({})).content[0].text),{code:"workspace-action-skipped"});
 lease.end();on=false;
 await assert.rejects(broker.begin({...args,sessionID}));
});