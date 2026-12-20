import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, mkdir, realpath, rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";

const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-session-fork-")));
const workspace=join(root,"project"), other=join(root,"other-project");
await Promise.all([mkdir(workspace),mkdir(other)]);
process.env.PAASTACODE_HOME=join(root,"isolated-state");
const {startServer}=await import("../src/server.mjs");
let app,foreign,browser,calls=0;
const provider=createServer(async(req,res)=>{
  let raw=""; for await(const part of req)raw+=part;
  const input=JSON.parse(raw);
  if(!input.stream){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({choices:[{message:{role:"assistant",content:"Local fixture"},finish_reason:"stop"}]}));return;}
  calls++;
  res.writeHead(200,{"content-type":"text/event-stream"});
  for(const [delta, finish_reason] of [[{role:"assistant",content:"Synthetic fork fixture answer."},null],[{},"stop"]]){
    res.write("data: "+JSON.stringify({id:"local-fixture",object:"chat.completion.chunk",created:1,model:input.model,choices:[{index:0,delta,finish_reason}]})+"\n\n");
  }
  res.end("data: [DONE]\n\n");
});
await new Promise(r=>provider.listen(0,"127.0.0.1",r));
const account={origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"fixture",tenantId:"test"},models:[{id:"synthetic",name:"Synthetic",supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:1}]};},
  async request(){return {sessions:[]};}
};
const deployment={state:async()=>({connected:false})};
async function request(server,path,payload,status=200){
  const res=await fetch(server.url+"/api/"+path,{headers:{Authorization:"Bearer "+server.capability,"Content-Type":"application/json"},...(payload?{method:"POST",body:JSON.stringify(payload)}:{})});
  const data=await res.json();
  if(status===null)assert.ok(!res.ok);
  else assert.equal(res.status,status,JSON.stringify(data));
  return data;
}
const call=(...args)=>request(app,...args);
const visibleText=messages=>messages.map(item=>[item.info.role,item.parts.filter(part=>part.type==="text").map(part=>part.text)]);
async function waitFor(work){
  for(let i=0;i<200;i++){const value=await work();if(value)return value;await new Promise(r=>setTimeout(r,150));}
  throw Error("Session fixture did not become idle");
}
try{
  app=await startServer({workspace,account,deployment});
  await call("state");await call("ready",{});
  const original=await call("sessions",{});
  await call("prompt",{id:original.id,text:"Context for the native fork fixture",model:"synthetic",phase:"build"});
  const before=await waitFor(async()=>{
    const messages=await call("messages?id="+original.id);
    return messages.at(-1)?.info.time?.completed&&!(await call("status"))[original.id]&&messages;
  });
  const selected=(await call("sessions")).find(item=>item.id===original.id);
  await call("sessions/fork",{id:original.id,updated:selected.time.updated-1},null);
  const noAuth=await fetch(app.url+"/api/sessions/fork",{method:"POST",body:"{}"});assert.equal(noAuth.status,401);
  foreign=await startServer({workspace:other,account,deployment});
  await request(foreign,"state");await request(foreign,"ready",{});
  await request(foreign,"sessions/fork",{id:original.id,updated:selected.time.updated},null);
  assert.deepEqual(await request(foreign,"sessions"),[]);
  await foreign.close();foreign=null;
  browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
  const page=await browser.newPage({viewport:{width:320,height:820}});
  await page.addInitScript(()=>{window.paastacodeDesktop={windows:true,layout(){},menu(){},onShortcut(){},onDraft(){}};});
  const error=[],forkRequests=[],startCalls=calls,responses=[];
  page.on("response",response=>{if(response.url().includes("/api/"))responses.push([new URL(response.url()).pathname,response.status()]);});
  page.on("pageerror",err=>error.push(err.message));
  page.on("request",r=>{if(r.url().endsWith("/api/sessions/fork"))forkRequests.push(r.postDataJSON());});
  await page.goto(app.launchUrl);
  const row=page.locator('[data-session="'+original.id+'"]');
  try{await row.waitFor({state:"attached",timeout:12000});}
  catch(errorObserved){console.info({responses,error,body:(await page.locator("body").innerText()).slice(0,600),apiRows:await call("sessions")});throw errorObserved;}
  if(!await row.isVisible())await page.locator("#desk-rail, #menu").filter({visible:true}).click();
  await page.locator("#manage-sessions").click();await row.click();
  const button=page.getByRole("button",{name:"ساخت شاخه از گفتگو",exact:true});
  await button.click();
  const dialog=page.locator("#session-manage-dialog");
  await dialog.waitFor();
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth));
  await page.keyboard.press("Escape");assert.equal(forkRequests.length,0);
  await button.click();
  const creation=page.waitForResponse(r=>r.url().endsWith("/api/sessions/fork")&&r.request().method()==="POST");
  await dialog.getByRole("button",{name:"ساخت شاخه",exact:true}).click();
  const response=await creation;
  const fork=await response.json();assert.equal(response.status(),200,JSON.stringify(fork));
  assert.equal(forkRequests.length,1);assert.notEqual(fork.id,original.id);
  assert.deepEqual(await call("messages?id="+original.id),before);
  assert.deepEqual(visibleText(await call("messages?id="+fork.id)),visibleText(before));
  assert.equal(calls,startCalls,"Fork must not infer or run anything");
  await page.locator('[data-session="'+fork.id+'"]').click();
  await page.getByText("Synthetic fork fixture answer.",{exact:true}).waitFor();
  const items=await call("sessions");
  assert.equal(items.length,2);
  assert(!items.find(item=>item.id===fork.id).parentID,"Deleting the original must not cascade into the fork");
  assert.deepEqual(error,[]);
  console.log("Pinned engine + Microsoft Edge: real branch, same history, original unchanged, new session shown, cancel/authorization/project/version guards, no inference.");
}finally{
  await browser?.close();await foreign?.close();await app?.close();
  provider.closeAllConnections();await new Promise(r=>provider.close(r));
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}

