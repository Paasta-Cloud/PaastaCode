import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdtemp,realpath,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,dirname,basename} from "node:path";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY,python=process.env.PAASTA_TEST_PYTHON;
const shim=String.raw`
import asyncio,http.server
class Config:
    def __init__(self,app,**kw):
        assert kw["host"]=="127.0.0.1" and kw["workers"]==1 and not kw["reload"]
        self.app=app
class Server:
    def __init__(self,config): self.config=config
    def run(self,sockets):
        assert len(sockets)==1 and sockets[0].getsockname()[0]=="127.0.0.1"
        app=self.config.app
        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self,*a): pass
            def do_GET(self):
                async def receive():return {"type":"http.request","body":b""}
                async def send(ev):
                    if ev["type"]=="http.response.start":
                        self.send_response(ev["status"])
                        for k,v in ev["headers"]:self.send_header(k.decode(),v.decode())
                        self.end_headers()
                    if ev["type"]=="http.response.body":self.wfile.write(ev.get("body",b""))
                asyncio.run(app({"type":"http","path":self.path},receive,send))
        web=http.server.HTTPServer(sockets[0].getsockname(),Handler,bind_and_activate=False)
        web.socket.close();web.socket=sockets[0]
        web.serve_forever()
`;
const valid=String.raw`
import os
assert "PASTA_SYNTHETIC_SECRET" not in os.environ
async def app(scope,receive,send):
    path=scope["path"]
    if path=="/":
        await send({"type":"http.response.start","status":200,"headers":[(b"content-type",b"text/html")]})
        await send({"type":"http.response.body","body":b"<h1>Owned backend fixture</h1>"})
        return
    await send({"type":"http.response.start","status":200,"headers":[(b"content-type",b"application/json")]})
    await send({"type":"http.response.body","body":b'{"ok":true,"private":"not exported"}'})
`;

test("normal chat exposes the backend tool, binds a user approval, verifies HTTP and shows its typed result",{skip:!binary||!python||process.platform!=="win32",timeout:52000},async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-backend-agent-fixture-")));
 const workspace=join(root,"project"),home=join(root,"home"),venv=join(workspace,".venv");
 await mkdir(workspace);await mkdir(home);
 await promisify(execFile)(python,["-I","-m","venv","--without-pip",venv],{windowsHide:true,timeout:14000});
 await mkdir(join(venv,"Lib","site-packages"),{recursive:true});
 await writeFile(join(venv,"Lib","site-packages","uvicorn.py"),shim);
 await writeFile(join(workspace,"server.py"),valid);
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";
 const {startServer}=await import("../src/server.mjs");const {OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const main="fixture",owner={id:"test-suite",tenantId:"test-fixture",name:"QA only"};
 const name="paasta_scope_backend_preview",wire=[],rejected=[],wait=ms=>new Promise(r=>setTimeout(r,ms));
 let app,shown="";
 const mock=createServer(async(req,res)=>{
   try{
    let b="";for await(const chunk of req)b+=chunk;const p=JSON.parse(b);
    const tool=p.messages.at(-1),frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"case-"+wire.length,object:"chat.completion.chunk",model:main,choices:[{index:0,delta,finish_reason}]})+"\n\n";
    if(tool.role==="tool"){
      assert.equal(p.tools,undefined);assert.deepEqual(JSON.parse(tool.content),{code:"backend-preview-visible"});
      assert.doesNotMatch(JSON.stringify(p),/127\.0\.0\.1|Owned backend fixture|\.venv/);
      wire.push("result");res.writeHead(200,{"content-type":"text/event-stream"});
      res.end(frame({role:"assistant",content:"Owned startup was verified and opened."})+frame({},"stop")+"data: [DONE]\n\n");return;
    }
    const defs=p.tools?.map(x=>x.function.name)??[];
    assert.deepEqual(defs,[name]);assert.match(p.messages[0].content,/capability directory/);
    assert.match(p.messages[0].content,/For THIS turn callable: paasta_scope_backend_preview/);
    assert.match(p.messages[0].content,/paasta_scope_project_inspection/);
    wire.push("offer");res.writeHead(200,{"content-type":"text/event-stream"});
    res.end(frame({role:"assistant",tool_calls:[{index:0,id:"call-backend",type:"function",function:{name,arguments:"{}"}}]})+frame({},"tool_calls")+"data: [DONE]\n\n");
   } catch(e){rejected.push(e);res.writeHead(400);res.end("{}");}
 });
 await new Promise(r=>mock.listen(0,"127.0.0.1",r));
 const account={origin:"http://127.0.0.1:"+mock.address().port,credentials:{token:"fixture",aiKey:"fixture-loopback"},async identity(){return owner},async context(){return {account:owner,coding:{mode:"subscription",active:true},features:{},models:[{id:main,name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:100,input_modalities:["text"]}]}}};
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{home,binary}),deployment:{state:async()=>({connected:false})},auraCanary:false,daemon:true});
  await app.ensureReady();
  const api=async(path,body)=>{const r=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json","x-paasta-render-evidence":"1"},...(body===undefined?{}:{method:"POST",body:JSON.stringify(body)})});return {status:r.status,data:await r.json()}};
  const {data:{id}}=await api("sessions",{});
  await api("desk/next");
  const prompt=await api("prompt",{id,model:main,text:"میشه بیاریش تو مرورگر داخلی بالا؟ بک‌اندش هنوز بالا نیست."});
  assert.equal(prompt.status,200);
  let asked=false,rows=[];
  for(let i=0;i<220;i++){
   assert.ifError(rejected[0]);
   const pending=(await api("questions")).data;
   if(pending.length){
     assert.equal(asked,false);assert.equal(shown,"");assert.deepEqual(wire,["offer"]);
     const offer=pending[0];assert.equal(offer.sessionID,id);assert.match(offer.questions[0].text,/server\.py:app/);
     assert.equal((await api("question",{id:offer.id,reject:false,answers:[[offer.questions[0].options[0].label]]})).status,200);asked=true;
   }
   const {data:task}=await api("desk/next");
   if(task.id){
     assert.equal(asked,true);assert.equal(task.action,"qa-backend-show-owned");
     assert.match(task.target,/^http:\/\/127\.0\.0\.1:\d+\/$/);
     assert.match(await (await fetch(task.target)).text(),/Owned backend fixture/);
     const health=await (await fetch(new URL("/api/status",task.target))).json();assert.equal(health.ok,true);
     shown=task.target;
     for(let k=0;k<2;k++)assert.equal((await api("desk/result",{id:task.id,check:true})).status,200);
     assert.equal((await api("desk/result",{id:task.id,result:{code:"project-preview-tab-shown"}})).status,200);
   }
   rows=(await api("messages?id="+id)).data;
   if(rows.some(row=>row.parts?.some(part=>part.text==="Owned startup was verified and opened.")))break;
   await wait(80);
  }
  assert.ifError(rejected[0]);assert.equal(asked,true);assert.ok(shown);assert.deepEqual(wire,["offer","result"]);
  assert.ok(rows.some(row=>row.parts?.some(part=>part.state?.metadata?.backendPreview?.code==="backend-preview-visible")));
  await app.close();app=null;await assert.rejects(fetch(shown));
 }finally{
  await app?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));
  if(dirname(root)===base&&/^paasta-backend-agent-fixture-/.test(basename(root))&&await realpath(root).catch(()=>null)===root)
    await rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:120}).catch(()=>{});
 }
});
