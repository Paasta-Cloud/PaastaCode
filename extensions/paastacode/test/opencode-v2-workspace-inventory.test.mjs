import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,symlink,link,realpath,rm} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {startOpenCodeV2WorkspaceToolBroker,openCodeV2WorkspaceToolTokenEnv,openCodeV2WorkspaceInventoryToolName,openCodeV2WorkspaceToolName,acceptsOpenCodeV2WorkspaceWireTools,selectOpenCodeV2WorkspaceWireTools} from "../src/opencode-v2-workspace-tools.mjs";

const sessionID="ses_inventoryFixture";
const expires=()=>Date.now()+10000;
function rpc(broker){
 const url=broker.configFragment.mcp.servers.paasta_scope.url;
 const headers={"Content-Type":"application/json",Authorization:"Bearer "+broker.engineEnv[openCodeV2WorkspaceToolTokenEnv]};
 return async(method,params)=> {
   const response=await fetch(url,{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:9,method,params})});
   assert.equal(response.status,200);
   return (await response.json()).result;
 };
}
function asWire(tool,path){
 const name=tool.name==="workspace_inventory"?openCodeV2WorkspaceInventoryToolName:openCodeV2WorkspaceToolName;
 const definition={name,description:tool.description,parameters:tool.inputSchema,strict:false};
 return path==="/chat/completions"?{type:"function",function:definition}:{type:"function",...definition};
}

test("V2 inventory exact catalog, no caller paths, one owned lease, proof and private exclusions",async()=>{
 const temp=await realpath(tmpdir());
 const root=await mkdtemp(join(temp,"paasta-inventory-fixture-"));
 const brokerRoot=await realpath(root);
 let broker,lease,owned=true;
 try{
   for(const name of ["src","src/deeper","src/deeper/deepest",".hidden","private","node_modules"])await mkdir(join(root,name),{recursive:true});
   const names=["README.md","src/app.mjs","src/second.py","src/deeper/deep.mjs",".env","private/token.txt",".hidden/one.txt","node_modules/lib.js","picture.png","src/"+("ghp_"+"x".repeat(25)+".js")];
   for(const name of names)await writeFile(join(root,name),"fixture bytes must never be shown");
   await link(join(root,"src/second.py"),join(root,"src/alias.py"));
   await symlink(join(root,"src"),join(root,"alias-directory"),"junction").catch(error=>{
     if(!["EPERM","EACCES","ENOSYS"].includes(error.code))throw error;
   });
   broker=await startOpenCodeV2WorkspaceToolBroker({workspace:brokerRoot,inventoryEnabled:true,ownsWorkspace:(id,path)=>owned&&id===sessionID&&path===brokerRoot});
   const request=rpc(broker);
   const {tools}=await request("tools/list");
   assert.deepEqual(tools.map(t=>t.name),["workspace_read","workspace_inventory"]);
   const [,inventory]=tools;
   assert.deepEqual(inventory.inputSchema,{type:"object",additionalProperties:false,required:[],properties:{}});
   for(const path of ["/chat/completions","/responses"]){
     const wire=tools.map(t=>asWire(t,path));
     assert.equal(acceptsOpenCodeV2WorkspaceWireTools(path,[wire[1]],"inventory"),true);
     assert.equal(acceptsOpenCodeV2WorkspaceWireTools(path,[wire[1]]),false);
     assert.deepEqual(selectOpenCodeV2WorkspaceWireTools(path,wire,"read"),[wire[0]]);
     assert.deepEqual(selectOpenCodeV2WorkspaceWireTools(path,wire,"inventory"),[wire[1]]);
     assert.deepEqual(selectOpenCodeV2WorkspaceWireTools(path,wire,"none"),[]);
     assert.equal(selectOpenCodeV2WorkspaceWireTools(path,[wire[0],wire[0]],"read"),null);
     assert.equal(selectOpenCodeV2WorkspaceWireTools(path,[wire[0],{type:"mcp",name:"bad"}],"none"),null);
     assert.equal(selectOpenCodeV2WorkspaceWireTools(path,[wire[0]],"inventory"),null);
   }
   const call=(name,args)=>request("tools/call",{name,arguments:args});
   assert.equal((await call("workspace_inventory",{})).isError,true);
   await assert.rejects(broker.begin({sessionID:"ses_foreign",expires:expires(),inventory:true}),{code:"v2_inventory_scope_ended"});
   lease=await broker.begin({sessionID,expires:expires(),inventory:true});
   assert.equal(lease.toolName,openCodeV2WorkspaceInventoryToolName);
   await assert.rejects(broker.begin({sessionID,expires:expires(),inventory:true}),{code:"v2_workspace_tool_scope_busy"});
   assert.equal((await call("workspace_inventory",{path:".."})).isError,true);
   assert.equal((await call("workspace_read",{path:"README.md",start:1,end:1})).isError,true);
   const answer=(await call("workspace_inventory",{})).content[0].text;
   const result=JSON.parse(answer);
   assert.deepEqual(result.entries,[{path:"README.md",kind:"file"},{path:"src",kind:"directory"},{path:"src/app.mjs",kind:"file"},{path:"src/deeper",kind:"directory"}]);
   assert.equal(result.limited,true);
   assert.doesNotMatch(answer,/fixture bytes|alias|node_modules|hidden|private|picture|\.env|ghp_|deep\.mjs/);
   assert.deepEqual(lease.result(),{args:{},result:answer});
   assert.equal(lease.acceptsResult({},answer),true);
   assert.equal(lease.acceptsResult({depth:2},answer),false);
   assert.equal(lease.acceptsResult({},answer+" "),false);
   assert.deepEqual(JSON.parse((await call("workspace_inventory",{})).content[0].text),{code:"workspace-action-skipped"});
   lease.end();assert.equal(lease.result(),null);
   for(let i=0;i<30;i++)await writeFile(join(root,"entry-"+String(i).padStart(2,"0")+".mjs"),"not shown");
   lease=await broker.begin({sessionID,expires:expires(),inventory:true});
   const page=JSON.parse((await call("workspace_inventory",{})).content[0].text);
   assert.equal(page.entries.length,24);
   assert.equal(page.limited,true);
   lease.end();
   lease=await broker.begin({sessionID,expires:expires(),inventory:true});
   owned=false;
   assert.equal((await call("workspace_inventory",{})).isError,true);
   assert.equal(lease.result(),null);
 }finally{
   lease?.end();await broker?.close();
   if(await realpath(root).catch(()=>null)===brokerRoot&&dirname(brokerRoot)===temp)await rm(root,{recursive:true,force:true});
 }
});

// The real native provider may normalize JSON schemas; this checks the actual
// catalog and tool dispatch instead of inferring them from MCP tools/list.
const engine=process.env.PAASTA_OPENCODE_V2_LAB_BINARY;
test("official V2 invokes a no-argument inventory and keeps read and inventory schemas exact",{skip:!engine,timeout:45000},async()=>{
 const [{createServer},{once},{withOpenCodeV2Lab}]=await Promise.all([
   import("node:http"),import("node:events"),import("../src/opencode-v2-lab.mjs")
 ]);
 const temp=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(temp,"paasta-inventory-native-")));
 let broker,lease,session,modelCalls=0,receipt=false,error;
 const mock=createServer(async(req,res)=>{
   try{
     const chunks=[];for await(const chunk of req)chunks.push(chunk);
     const payload=JSON.parse(Buffer.concat(chunks).toString("utf8"));
     assert.equal(req.url,"/chat/completions");
     assert.equal(req.headers["x-opencode-session-id"],session);
     assert.equal(payload.model,"fixture");
     const inventory=selectOpenCodeV2WorkspaceWireTools(req.url,payload.tools,"inventory");
     assert.ok(inventory,"live inventory normalized schema mismatch: "+JSON.stringify(payload.tools));
     assert.ok(selectOpenCodeV2WorkspaceWireTools(req.url,payload.tools,"read"),"read must not disappear from native catalog");
     modelCalls++;
     const result=payload.messages?.find(row=>row.role==="tool");
     const call={index:0,id:"call_inventory_fixture",type:"function",function:{name:openCodeV2WorkspaceInventoryToolName,arguments:"{}"}};
     const proof=lease?.result();
     receipt=!!result&&!!proof&&result.content===proof.result&&lease.acceptsResult({},proof.result);
     const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model:"fixture",choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
     res.writeHead(200,{"content-type":"text/event-stream"});
     res.end((result?frame({role:"assistant",content:"Inventory fixture completed"})+frame({},"stop"):
       frame({role:"assistant",tool_calls:[call]})+frame({},"tool_calls"))+"data: [DONE]\n\n");
   }catch(e){error=e;res.writeHead(400,{"content-type":"application/json"}).end('{"error":"inventory fixture did not match"}');}
 });
 mock.listen(0,"127.0.0.1");await once(mock,"listening");
 try{
   await writeFile(join(workspace,"fixture.js"),"// not shown\n");
   broker=await startOpenCodeV2WorkspaceToolBroker({workspace,inventoryEnabled:true,ownsWorkspace:id=>id===session});
   const {configFragment,engineEnv}=broker,{permissions}=configFragment;
   const config={model:"paasta/fixture",share:"disabled",permissions,
     agents:{build:{system:"Use only fixture workspace inventory.",permissions}},
     providers:{paasta:{package:"@opencode/ai/providers/openai-compatible",env:["PAASTA_OPENCODE_V2_RELAY_TOKEN"],
       settings:{baseURL:"http://127.0.0.1:"+mock.address().port,apiKey:"{env:PAASTA_OPENCODE_V2_RELAY_TOKEN}"},models:{fixture:{capabilities:{tools:true,input:["text"],output:["text"]},limit:{context:32000,output:4096}}}}},
     mcp:configFragment.mcp,
     policies:[{action:"provider.use",resource:"*",effect:"deny"},{action:"provider.use",resource:"paasta",effect:"allow"},
       ...configFragment.policies,...["plugin.use","skill.use","integration.connect"].map(action=>({action,resource:"*",effect:"deny"}))]
   };
   await withOpenCodeV2Lab(engine,async({request})=>{
     let ready=false;
     for(let i=0;i<40&&!ready;i++){
       const [models,mcp]=await Promise.all([request("/api/model"),request("/api/mcp")]);
       ready=models.data?.data?.length===1&&models.data.data[0]?.providerID==="paasta"&&mcp.data?.data?.some(x=>x.name==="paasta_scope"&&x.status?.status==="connected");
       if(!ready)await new Promise(r=>setTimeout(r,150));
     }
     assert.ok(ready);
     session=(await request("/api/session",{method:"POST",body:{title:"Synthetic private inventory"}})).data?.data?.id;
     lease=await broker.begin({sessionID:session,inventory:true,expires:Date.now()+15000});
     const path="/api/session/"+session;
     assert.equal((await request(path+"/prompt",{method:"POST",body:{text:"Inventory fixture",resume:true}})).status,200);
     let complete=false;
     for(let i=0;i<50&&!complete&&!error;i++){
       complete=JSON.stringify((await request(path+"/message")).data).includes("Inventory fixture completed");
       if(!complete)await new Promise(r=>setTimeout(r,150));
     }
     if(error)throw error;
     assert.ok(complete);assert.ok(receipt);assert.equal(modelCalls,2);
     assert.deepEqual(JSON.parse(lease.result().result),{entries:[{path:"fixture.js",kind:"file"}],limited:false});
   },{config,fixtureWorkspaceToken:engineEnv[openCodeV2WorkspaceToolTokenEnv]});
 }finally{
   lease?.end();await broker?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));
   if(await realpath(workspace).catch(()=>null)===workspace&&dirname(workspace)===temp)await rm(workspace,{recursive:true,force:true});
 }
});
