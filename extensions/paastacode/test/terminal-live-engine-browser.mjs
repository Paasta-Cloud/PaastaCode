import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,realpath,rm,writeFile} from "node:fs/promises";
import {join,dirname,basename,resolve} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";

const directory=await realpath(tmpdir());
const root=await realpath(await mkdtemp(join(directory,"paasta-live-bash-")));
const workspace=join(root,"project");await mkdir(workspace);process.env.PAASTACODE_HOME=join(root,"state");
const {startServer}=await import("../src/server.mjs");
let actualShell=false,nextRequests=0;
const timed=process.argv.includes("--timeout");
const command="node terminal-fixture.cjs";
await writeFile(join(workspace,"terminal-fixture.cjs"),'console.log("fixture-live-stdout"); setTimeout(() => console.error("fixture-live-stderr"),3500); setTimeout(() => console.log("fixture-process-done"),7000);');
const provider=createServer(async(req,res)=>{
  try{
    let raw="";for await(const chunk of req)raw+=chunk;
    const input=JSON.parse(raw);
    const tools=(input.tools||[]).map(t=>t.function?.name);
    const hasResult=input.messages?.some(msg=>msg.role==="tool");
    const isFixture=input.messages?.some(msg=>JSON.stringify(msg.content).includes("Run this terminal fixture once"));
    const call=isFixture&&tools.includes("bash")&&!hasResult&&nextRequests===0;
    if(call){actualShell=true;nextRequests++;}
    const delta=call?{tool_calls:[{index:0,id:"call_live_fixture",type:"function",function:{name:"bash",arguments:JSON.stringify({command,description:"Run the isolated terminal fixture",timeout:timed?4500:25000})}}]}:{content:"Terminal fixture finished."};
    res.writeHead(200,{"content-type":"text/event-stream"});
    for(const [d,f] of [[delta,null],[{},call?"tool_calls":"stop"]])
      res.write("data: "+JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:"fixture",choices:[{index:0,delta:d,finish_reason:f}],usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}})+"\n\n");
    res.end("data: [DONE]\n\n");
  }catch{res.writeHead(500).end();}
});
await new Promise(r=>provider.listen(0,"127.0.0.1",r));
const account={origin:"http://127.0.0.1:"+provider.address().port,credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},
  coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
  input_toman_per_million:1,output_toman_per_million:1}],features:{}};},async request(){throw Error("unexpected account call");}};
let app,browser;
try{
  app=await startServer({account,workspace,auraCanary:false});
  const headers={Authorization:"Bearer "+app.capability,"Content-Type":"application/json"};
  const request=async(path,payload)=>{
    const r=await fetch(app.url+"/api/"+path,{headers,...(payload?{method:"POST",body:JSON.stringify(payload)}:{})});
    const result=await r.json();assert(r.ok,JSON.stringify(result));return result;
  };
  await request("state");await request("ready",{});
  const session=await request("sessions",{});
  await request("prompt",{id:session.id,model:"fixture",phase:"build",text:"Run this terminal fixture once"});
  let permission;
  for(let i=0;i<100&&!permission;i++){
    permission=(await request("permissions")).find(p=>p.sessionID===session.id&&p.permission==="bash");
    if(!permission)await new Promise(r=>setTimeout(r,150));
  }
  assert(actualShell,"real pinned engine must accept the named shell tool");
  assert(permission&&JSON.stringify(permission).includes("terminal-fixture.cjs"),"review permission still gates this exact command");
  browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
  const page=await browser.newPage({viewport:{width:390,height:780}});
  page.setDefaultTimeout(18000);
  await page.goto(app.launchUrl);
  await page.locator("#menu").click();
  await page.locator('#sessions button[data-session="'+session.id+'"]').click();
  if(await page.locator("#rail-close").isVisible())await page.locator("#rail-close").click();
  const live=page.locator('#messages details[data-kind=command]');
  await live.first().waitFor({state:"visible"});
  if(!await live.first().evaluate(el=>el.open))await live.first().locator("summary").click();
  await request("permission",{id:permission.id,reply:"once"});
  const pre=live.first().locator(".pc-terminal-output");
  await pre.getByText("fixture-live-stdout",{exact:false}).or(pre.filter({hasText:"fixture-live-stdout"})).first().waitFor();
  assert.equal(await live.first().getAttribute("data-status"),"running",await pre.textContent());
  assert(!((await pre.textContent())||"").includes("fixture-process-done"));
  if(!timed){
    await mkdir(resolve(".artifacts"),{recursive:true});
    await live.first().screenshot({path:".artifacts/terminal-live-engine-390.png",animations:"disabled",timeout:3500});
  }
  await pre.filter({hasText:"fixture-live-stderr"}).waitFor();
  if(timed){
    await page.locator('#messages details[data-kind=command][data-terminal-timeout]').waitFor();
    assert.equal(await live.first().getAttribute("data-status"),"error");
    assert(!(await pre.textContent()).includes("fixture-process-done"));
    assert(!(await pre.textContent()).includes("<shell_metadata>"));
  }else{
    await pre.filter({hasText:"fixture-process-done"}).waitFor();
    await page.locator('#messages details[data-kind=command][data-status=completed]').waitFor();
  }
  assert.equal(nextRequests,1);
  console.log("PASS installed OpenCode + real command fixture: approval, live stdout and stderr, "+(timed?"native deadline without false success":"completion")+"; no provider billing");
}finally{
  await browser?.close();await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
  assert.equal(dirname(root),directory);assert.match(basename(root),/^paasta-live-bash-/);
  await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
