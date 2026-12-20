// Real local Electron, V2 broker, Python ASGI backend preview and WebContentsView.
// Only the test process's OS show/focus methods are suppressed. No paid calls.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createServer} from "node:http";
import {mkdtemp,mkdir,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,join,resolve} from "node:path";
import {_electron as electron} from "playwright";

const temp=await realpath(tmpdir());
const root=await realpath(await mkdtemp(join(temp,"paasta-native-backend-fixture-")));
const profile=join(root,"profile"),home=join(root,"state"),workspace=join(root,"project");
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
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let providerCalls=0,app;
const wire=[],wireErrors=[];
let fixture502=0;
const turn502="بررسی واقعی خطای 502 قبل از اجرا";
const mock=createServer(async(req,res)=>{
 if(req.method==="POST"&&req.url?.startsWith("/api/ai/")){
   providerCalls++;
   try{
     let raw=""; for await(const chunk of req)raw+=chunk;
     const payload=JSON.parse(raw), tool="paasta_scope_workspace_action";
     if(payload.messages.at(-1)?.role==="user"&&payload.messages.at(-1)?.content===turn502){
       fixture502++;
       res.writeHead(502,{"Content-Type":"application/json"});
       res.end(JSON.stringify({error:{code:"provider_unavailable",type:"provider_unavailable",message:"Temporary upstream error"}}));return;
     }
     const last=payload.messages.at(-1), frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"native-backend-"+providerCalls,object:"chat.completion.chunk",model:"synthetic",choices:[{index:0,delta,finish_reason}]})+"\n\n";
     let reply;
     if(last.role==="tool"){
       assert.deepEqual(JSON.parse(last.content),{code:"backend-preview-visible"});wire.push("visible");
       reply=frame({role:"assistant",content:"Local backend opened."})+frame({},"stop");
     }else{
       assert.deepEqual(payload.tools?.map(row=>row.function.name),[tool]);
       const choices=payload.tools[0].function.parameters.properties.action.enum;
       assert.deepEqual(choices,["backend_preview","backend_status","browser_layout","developer_checks","inventory","discover"]);
       assert.deepEqual(Object.keys(payload.tools[0].function.parameters.properties),["action"]);
       wire.push("offered");
       reply=frame({role:"assistant",tool_calls:[{index:0,id:"native_backend_call",type:"function",function:{name:tool,arguments:JSON.stringify({action:"backend_preview"})}}]})+frame({},"tool_calls");
     }
     res.writeHead(200,{"content-type":"text/event-stream"});res.end(reply+"data: [DONE]\n\n");return;
   }catch(error){wireErrors.push(error);res.writeHead(400);res.end("{}");return;}
 }
 if(req.url!=="/api/paastacode/connection"){res.writeHead(404);res.end("{}");return;}
 res.setHeader("Content-Type","application/json");
 res.end(JSON.stringify({account:{id:"synthetic-preview",tenantId:"synthetic-preview",name:"QA only"},
   coding:{mode:"subscription",active:true},features:{},
   models:[{id:"synthetic",name:"Synthetic",input_toman_per_million:100,output_toman_per_million:200,
     supported_parameters:["tools"],context_length:4096,max_output_tokens:512}]}));
});
async function wait(check,label,ms=12000){
 const end=Date.now()+ms;while(Date.now()<end){const value=await check();if(value)return value;await pause(150);}
 throw Error("Did not observe "+label);
}
try{
 const python=process.env.PAASTA_TEST_PYTHON;
 assert(python,"set PAASTA_TEST_PYTHON to the trusted local Windows Python executable");
 await mkdir(profile);await mkdir(home);await mkdir(workspace);
 const venv=join(workspace,".venv");
 execFileSync(python,["-I","-m","venv","--without-pip",venv],{windowsHide:true,timeout:14000});
 await mkdir(join(venv,"Lib","site-packages"),{recursive:true});
 await writeFile(join(venv,"Lib","site-packages","uvicorn.py"),shim);
 await writeFile(join(workspace,"server.py"),valid);
 await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+mock.address().port;
 process.env.PAASTACODE_HOME=home;process.env.PAASTACODE_ENGINE="v2";process.env.PAASTACODE_CONSOLE=origin;
 const {writePrivate,readPrivate}=await import("../src/account.mjs");
 await writePrivate(join(home,"account.json"),{origin,token:"paasta_"+"s".repeat(43),aiKey:"paasta_ai_"+"s".repeat(43),dailyLimitToman:100});
 app=await electron.launch({executablePath:resolve("node_modules/electron/dist/electron.exe"),
   args:[".",`--user-data-dir=${profile}`,`--workspace=${workspace}`],
   env:{...process.env,PAASTACODE_DESKTOP_HEADLESS_TEST:"1"}});
 console.log("isolated Electron process launched");
 await app.evaluate(({BrowserWindow})=>{
   for(const action of ["show","showInactive","focus","restore"])BrowserWindow.prototype[action]=function(){};
 });
 const page=await wait(()=>app.windows().find(w=>/^http:\/\/127\.0\.0\.1:/.test(w.url())),"real local app renderer");
 await page.locator("#composer").waitFor({state:"attached"});
 const skip=page.locator("#first-launch-skip");if(await skip.isVisible())await skip.click();
 const {workspaceKey}=await import("../src/runtime.mjs");
 const conn=await readPrivate(join(home,"workspace-"+workspaceKey(workspace)+".json"));
 assert(conn,"fixture broker writes authenticated connection metadata");
 async function api(route,body,auth=true){
   const response=await fetch(conn.url+"/api/"+route,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",
     ...(auth?{Authorization:"Bearer "+conn.capability}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(22000)});
   return {status:response.status,data:await response.json()};
 }
 const state=await wait(async()=>{const r=await api("state");return r.data?.configured===true&&r.data},"connected synthetic account");
 console.log("native local V2 state configured");
 assert.equal(state.engineVersion,"2.6.6");
 assert.equal(state.features?.projectPreviewLifecycle,true);
 const session=(await api("sessions",{})).data.id, foreign=(await api("sessions",{})).data.id;
 assert.match(session,/^ses_/);assert.match(foreign,/^ses_/);
 const path="v2/backend-preview/";
 assert.equal((await api(path+"preview",{id:session},false)).status,401);
 const review=await wait(async()=>{const r=await api(path+"preview",{id:session});return r.status!==403&&r;},"native backend recipe approval");
 assert.equal(review.status,200);assert.equal(review.data.code,"backend-preview-review");
 assert.equal(review.data.entry,"server.py:app");
 assert.equal((await api(path+"start",{id:session,ticket:review.data.ticket,confirmed:false})).status,403);
 assert.equal((await api(path+"start",{id:foreign,ticket:review.data.ticket,confirmed:true})).data.code,"backend-preview-review-unavailable");
 const launch=await api(path+"start",{id:session,ticket:review.data.ticket,confirmed:true});
 assert.deepEqual(launch,{status:200,data:{code:"backend-preview-visible"}});
 const inspect=()=>app.evaluate(async({BrowserWindow})=>{
   for(const window of BrowserWindow.getAllWindows())for(const view of window.contentView.children){
     const web=view.webContents;
     if(!web||web.isDestroyed()||!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(web.getURL()))continue;
     const tile=await web.executeJavaScript("document.querySelector('h1')?.textContent");
     if(tile==="Owned backend fixture")return {tile,url:web.getURL(),width:view.getBounds().width};
   }return null;
 });
 const shown=await wait(inspect,"real internal Electron view serving isolated backend HTML");
 assert(shown.width>0);
 assert.match(shown.url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
 assert.equal(await (await fetch(shown.url)).text(),"<h1>Owned backend fixture</h1>");
 assert.deepEqual(await api(path+"stop",{id:foreign,confirmed:true}),{status:200,data:{code:"backend-preview-no-active"}});
 assert.deepEqual(await api(path+"stop",{id:session,confirmed:true}),{status:200,data:{code:"backend-preview-stopped",tabClosed:true}});
 await wait(async()=>!await inspect(),"closed internal backend tab");
 await assert.rejects(fetch(shown.url,{signal:AbortSignal.timeout(2500)}));
 assert.equal(providerCalls,0);
 await page.locator("#prompt").fill("خودت راهش بنداز و نتیجه رو نشونم بده");
 await page.locator("#composer").evaluate(node=>node.requestSubmit());
 const question=await wait(async()=>{
   assert.ifError(wireErrors[0]);
   const rows=(await api("questions")).data;
   return Array.isArray(rows)&&rows.find(row=>row.questions?.[0]?.text?.includes("server.py:app"));
 },"approval generated from Electron chat",20000);
 assert.deepEqual(wire,["offered"]);
 assert.equal((await api("question",{id:question.id,reject:false,answers:[[question.questions[0].options[0].label]]})).status,200);
 const live=await wait(inspect,"internal browser opened from Electron chat",24000);
 assert(live.width>0);
 await wait(()=>{assert.ifError(wireErrors[0]);return wire.includes("visible");},"native view receipt returned to model",14000);
 assert.deepEqual(wire,["offered","visible"]);
 await wait(async()=>{
   const r=(await api("messages?id="+question.sessionID)).data;
   return Array.isArray(r)&&r.some(row=>row.parts?.some(part=>part.state?.metadata?.backendPreview?.code==="backend-preview-visible"));
 },"verified backend receipt in chat history");
 assert.equal((await api(path+"stop",{id:question.sessionID,confirmed:true})).data.code,"backend-preview-stopped");
 await wait(async()=>!await inspect(),"closed chat-launched browser tab");
 await page.locator("#new").click();
 await page.locator("#prompt").fill(turn502);
 await page.locator("#composer").evaluate(node=>node.requestSubmit());
 const restore=page.getByRole("button",{name:/برگرداندن درخواست به کادر پیام|Restore request to composer/});
 try {await restore.waitFor({state:"visible",timeout:25000});}
 catch(e) {console.log("502 UI fixture",fixture502,await page.locator("#messages").innerText(),await page.locator("#notice").innerText(),wireErrors.map(x=>x.message));throw e;}
 assert(fixture502>=1);
 const attempts=fixture502;
 await restore.click();
 await wait(async()=>await page.locator("#prompt").inputValue()===turn502,"original 502 request restored without sending");
 assert.equal(fixture502,attempts);assert.deepEqual(wire,["offered","visible"]);
 console.log("Windows native 502 passed: actual HTTP 502 before tool calls, actionable card, original draft restored with no resend.");
 console.log("Windows Electron chat passed: composer, model protocol (local fixture), real backend, real internal browser, receipt.");
 console.log("Windows native V2 backend preview passed: reviewed Python launch, true internal WebContentsView, foreign request denied, owned stop closed view and listener.");
}finally{
 if(app)await Promise.race([app.close().catch(()=>{}),pause(3500)]);
 const {stopWorkspace}=await import("../src/workspace-service.mjs");await stopWorkspace(workspace).catch(()=>{});
 mock.closeAllConnections();if(mock.listening)await new Promise(r=>mock.close(r));
 assert.equal(dirname(root),temp);assert.match(basename(root),/^paasta-native-backend-fixture-/);
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:120});
}

