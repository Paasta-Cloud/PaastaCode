import assert from "node:assert/strict";
import test from "node:test";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {DatabaseSync} from "node:sqlite";
import {waitForEngineReady} from "../src/engine-ready.mjs";

const earlier="Earlier synthetic user text", prior="Earlier synthetic assistant text";
const attachment="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=";
const failedOutput="private-synthetic-failed-tool";
async function seedV1(home, workspace, profile) {
 const {engineCommand}=await import("../src/runtime.mjs");
 const legacy=join(home,"engine",profile),data=join(legacy,"data"),user=join(legacy,"fixture-user");
 await mkdir(user,{recursive:true});
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(path|pathext|systemroot|windir|comspec|temp|tmp|systemdrive|number_of_processors)$/i.test(key)));
 Object.assign(env,{HOME:user,USERPROFILE:user,APPDATA:user,LOCALAPPDATA:user,XDG_CONFIG_HOME:join(legacy,"config"),
   XDG_DATA_HOME:data,XDG_STATE_HOME:join(legacy,"scratch"),XDG_CACHE_HOME:join(legacy,"cache"),
   OPENCODE_SERVER_PASSWORD:"synthetic-v1-password",OPENCODE_DISABLE_MODELS_FETCH:"true",OPENCODE_DISABLE_PROJECT_CONFIG:"true",OPENCODE_DISABLE_AUTOUPDATE:"true",
   HTTP_PROXY:"http://127.0.0.1:9",HTTPS_PROXY:"http://127.0.0.1:9",NO_PROXY:"localhost,127.0.0.1",
   OPENCODE_CONFIG_CONTENT:JSON.stringify({permission:{"*":"deny"},plugin:[],autoupdate:false,share:"disabled"})});
 const child=engineCommand(["serve","--hostname","127.0.0.1","--port","0"],{cwd:workspace,env,stdio:["ignore","pipe","pipe"]});
 child.stderr.resume();let session;
 try{
  const url=await waitForEngineReady(child,{timeout:15000});
  child.stdout.resume();
  const response=await fetch(url+"/session",{method:"POST",headers:{Authorization:"Basic "+Buffer.from("opencode:synthetic-v1-password").toString("base64"),
    "Content-Type":"application/json"},body:JSON.stringify({title:"Synthetic V1 history"}),signal:AbortSignal.timeout(6000)});
  assert.equal(response.status,200);session=await response.json();assert.equal(session.version,"1.19.0");
 }finally{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,"exit");child.kill();await exited;}}
 const db=new DatabaseSync(join(data,"opencode","opencode.db"));
 const now=Date.now()-4000, userMsg="msg_00001fixture", assMsg="msg_00002fixture";
 try{
  const put=db.prepare("INSERT INTO message (id,session_id,time_created,time_updated,data) VALUES (?,?,?,?,?)");
  const part=db.prepare("INSERT INTO part (id,message_id,session_id,time_created,time_updated,data) VALUES (?,?,?,?,?,?)");
  const message=(id,time,obj)=>put.run(id,session.id,time,time,JSON.stringify(obj));
  const append=(id,parent,time,obj)=>part.run(id,parent,session.id,time,time,JSON.stringify(obj));
  message(userMsg,now,{role:"user",time:{created:now},agent:"build",model:{providerID:"paasta",modelID:"fixture-v2"}});
  append("prt_00001fixture",userMsg,now,{type:"text",text:earlier});
  append("prt_00002fixture",userMsg,now+1,{type:"file",mime:"image/png",filename:"fixture.png",url:"data:image/png;base64,"+attachment});
  message(assMsg,now+2,{role:"assistant",parentID:userMsg,mode:"build",agent:"build",providerID:"paasta",modelID:"fixture-v2",path:{cwd:workspace,root:workspace},cost:0,
    tokens:{input:10,output:10,reasoning:0,cache:{read:0,write:0}},finish:"stop",time:{created:now+2,completed:now+4}});
  append("prt_00003fixture",assMsg,now+3,{type:"tool",tool:"bash",callID:"call_fixture",state:{status:"error",input:{command:"synthetic-private-command"},error:failedOutput,time:{start:now+2,end:now+3}}});
  append("prt_00004fixture",assMsg,now+4,{type:"text",text:prior});
 }finally{db.close();}
 return session.id;
}

const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("selected V2 resumes genuine migrated V1 history through Paasta app without replaying files or failed tools",{skip:!binary,timeout:45000},async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-active-v2-"));
 const workspace=join(root,"real-project"),home=join(root,"state");
 await mkdir(workspace);await mkdir(home);
 const previous=process.env.PAASTACODE_HOME;process.env.PAASTACODE_HOME=home;
 const previousMode=process.env.PAASTACODE_ENGINE;process.env.PAASTACODE_ENGINE="v2";
 const {startServer}=await import("../src/server.mjs");
const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const model="fixture-v2",text="Reply with the exact fixture response",answer="V2 primary path confirmed";
 const requests=[],failures=[];
 const provider=createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const payload=JSON.parse(Buffer.concat(chunks).toString());
   assert.equal(req.url,"/api/ai/v1/chat/completions");assert.equal(req.headers.authorization,"Bearer synthetic-upstream-key");
   assert.equal(payload.model,model);assert.equal(payload.stream,true);assert.equal(payload.tools,undefined);
   assert.deepEqual(payload.messages.map(row=>row.role),["system","user","assistant","user"]);
   assert.equal(payload.messages[1].content,earlier);
   assert.equal(payload.messages[2].content,prior);
   assert.equal(payload.messages.at(-1).content,text);
   assert.ok(!JSON.stringify(payload).includes(attachment));
   assert.ok(!JSON.stringify(payload).includes("fixture.png"));
   assert.ok(!JSON.stringify(payload).includes(failedOutput));
   assert.ok(!JSON.stringify(payload).includes("synthetic-private-command"));
   assert.ok(!JSON.stringify(payload).includes("real-project"));
   requests.push(true);
   res.writeHead(200,{"Content-Type":"text/event-stream"});
   const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
   res.end(frame({role:"assistant",content:answer})+frame({},"stop")+"data: [DONE]\n\n");
  }catch(error){failures.push(error);if(!res.headersSent)res.writeHead(400,{"Content-Type":"application/json"});res.end("{}");}
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+provider.address().port;
 const identity={id:"synthetic-v2-owner",tenantId:"synthetic-v2-tenant",name:"Fixture"};
 const details={account:identity,models:[{id:model,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:200,input_modalities:["text"]}],features:{},coding:{mode:"payg"}};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic-upstream-key"},async context(){return details;},async identity(){return identity;}};
 
 let app;
 try{
  const id=await seedV1(home,workspace,createHash("sha256").update(origin+":"+identity.tenantId+":"+identity.id).digest("hex"));
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),deployment:{async state(){return {connected:false};}},auraCanary:false,evolutionCanary:false});
  await app.ensureReady();
  assert.equal(app.runtime.engineVersion,"2.6.6");
  async function api(path,body){
   const response=await fetch(app.url+"/api/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json"},
     ...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,data:await response.json()};
  }
  const selected=await api("runtime");assert.equal(selected.data.engineVersion,"2.6.6");
  const listing=await api("sessions"); assert.ok(listing.data.some(row=>row.id===id),"Migrated conversation was not listed");
  const history=await api("messages?id="+id);
  assert.equal(history.status,200);
  assert.ok(history.data.some(row=>row.parts.some(p=>p.text===earlier)));
  assert.ok(history.data.some(row=>row.parts.some(p=>p.text===prior)));
  assert.ok(!JSON.stringify(history.data).includes(failedOutput));
  assert.ok(history.data.some(row=>row.parts.some(p=>p.type==="file"&&p.url==="data:image/png;base64,"+attachment)));
  assert.deepEqual(requests,[]);
  const started=await api("prompt",{id,text,model});assert.equal(started.status,200,JSON.stringify(started.data));
  let response;
  for(let i=0;i<50&&!response;i++){
   const result=await api("messages?id="+id);
   if(result.status===200)response=result.data?.find(row=>row.info.role==="assistant"&&row.parts.some(part=>part.text===answer));
   if(!response)await new Promise(r=>setTimeout(r,150));
  }
  assert.ifError(failures[0]);assert.ok(response,"assistant message did not reach the application");assert.deepEqual(requests,[true]);
 }finally{
  if(app)await app.close();
  if(previousMode===undefined)delete process.env.PAASTACODE_ENGINE;else process.env.PAASTACODE_ENGINE=previousMode;
  provider.closeAllConnections();await new Promise(resolve=>provider.close(resolve));
  if(previous===undefined)delete process.env.PAASTACODE_HOME;else process.env.PAASTACODE_HOME=previous;
  await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:200});
 }
});
