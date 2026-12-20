import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("normal native V2 chat receives path-free MCP/skill directory and respects the filesystem opt-out",{skip:!binary,timeout:45000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-directory-native-")));
 const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
 const {startServer}=await import("../src/server.mjs"),{OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs"),
       {WorkspaceIntegrations}=await import("../src/integrations.mjs");
 const modelID="fixture/example",origin="https://console.paasta.cloud";
 const identity={id:"synthetic-directory-owner",tenantId:"synthetic-directory-tenant",name:"Fixture"};
 const details={account:identity,models:[{id:modelID,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:200,input_modalities:["text"],codingSubscription:true}],creditWeights:{weights:{[modelID]:1}},features:{},coding:{mode:"subscription",active:true}};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic-key"},context:async()=>details,identity:async()=>identity};
 const integrations=new WorkspaceIntegrations(workspace,origin+":"+identity.tenantId+":"+identity.id);
 await integrations.change(state=>{
   state.defaultMcpOptOut={filesystem:true};
   state.defaultSkillOptOut={"paasta-rtl-ui":true};
   state.servers.docker={enabled:true,type:"local",command:["PRIVATE_COMMAND"],environment:{TOKEN:"PRIVATE_TOKEN"}};
   state.servers["private-customer-alias"]={enabled:true,type:"remote",url:"https://private.invalid"};
   state.skills["paasta-project-docs"]={name:"paasta-project-docs",enabled:true,description:"Fixture",instructions:"PRIVATE_SKILL",files:[]};
 });
 const calls=[];
 const provider=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const payload=JSON.parse(Buffer.concat(chunks).toString());calls.push(payload);
  const chunk=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"directory",object:"chat.completion.chunk",model:modelID,choices:[{index:0,delta,finish_reason}]})+"\n\n";
  res.writeHead(200,{"content-type":"text/event-stream"});
  res.end(chunk({role:"assistant",content:"Fixture completed."})+chunk({},"stop")+"data: [DONE]\n\n");
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const realFetch=globalThis.fetch;
 globalThis.fetch=(input,init)=>String(input)===origin+"/api/ai/v1/chat/completions"?realFetch("http://127.0.0.1:"+provider.address().port+"/chat/completions",init):realFetch(input,init);
 let app;
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home:process.env.PAASTACODE_HOME}),daemon:true,auraCanary:false});
  await app.ensureReady();
  const api=async(path,body)=>{const response=await realFetch(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+app.capability,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();assert(response.ok,JSON.stringify(data));return data;};
  const {id}=await api("sessions",{});
  await api("prompt",{id,text:"List available integrations and skills.",model:modelID,workspaceTools:true});
  for(let turn=0;turn<70&&!calls.length;turn++)await new Promise(r=>setTimeout(r,50));
  assert.equal(calls.length,1);
  const [{messages,tools}]=calls;
  assert.ok((tools??[]).every(t=>t.function?.name==="paasta_scope_capability_discovery"),"a disabled inventory cannot be re-enabled by read-only discovery");
  assert.match(messages[0].content,/configured|saved but not callable in V2/);
  assert.match(messages[0].content,/disabled: filesystem/);
  assert.match(messages[0].content,/reference only; not callable in V2.*duckduckgo/);
  assert.match(messages[0].content,/reference only; not callable in V2.*ponytail/);
  assert.match(messages[0].content,/Additional custom entries not exposed or callable here: 1 mcp/);
  assert.match(messages[0].content,/disabled: paasta-rtl-ui/);
  assert.doesNotMatch(JSON.stringify(messages),/PRIVATE_|private\.invalid|private-customer-alias/);
 }finally{
  globalThis.fetch=realFetch;
  await app?.close();provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
  if(await realpath(root)===root&&dirname(root)===base)await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});