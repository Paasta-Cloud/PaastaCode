
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
const workspace=resolve(".artifacts/chat-load-"+process.pid);
await mkdir(workspace,{recursive:true});
process.env.PAASTACODE_HOME=resolve(".artifacts/chat-load-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const gate=()=>{let open;const wait=new Promise(resolve=>{open=resolve;});return {wait,open};};
const listed=gate(),titles=gate(),historyA=gate(),workflowB=gate(),recent=gate();
const sessions=[{id:"ses_one",title:"First",directory:workspace},{id:"ses_two",title:"Second",directory:workspace},{id:"ses_legacy",title:"New session",directory:workspace}];
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}}},async request(){throw Error("unexpected external call");}};
const message=text=>[{info:{id:"msg_fixture",role:"user",time:{created:1}},parts:[{id:"prt_fixture",type:"text",text}]}];
let legacyReads=0,promptWrites=0,workflowReads=0;
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(route,options){
  if(route==="/session"){await listed.wait;return sessions;}
  if(route==="/session/status")return {};
  if(route==="/session/ses_one/message"){await historyA.wait;return message("Stale conversation A");}
  if(route==="/session/ses_two/message")return message("Visible conversation B");
  if(route==="/session/ses_legacy/message"){legacyReads++;await titles.wait;return message("Inferred legacy title");}
  if(sessions.some(s=>"/session/"+s.id===route))return sessions.find(s=>"/session/"+s.id===route);
  if(options?.method==="POST")promptWrites++;
  return [];
}};
const app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
  const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[];
  page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
  await page.route("**/api/state",async route=>{
    const f=await route.fetch(),data=await f.json();
    data.features.modelWorkflow=true;data.features.conversationRecency=true;
    await route.fulfill({response:f,json:data});
  });
  await page.route("**/api/workflow?id=ses_two",async route=>{workflowReads++;await workflowB.wait;await route.continue();});
  await page.route("**/api/conversations/open",async route=>{await recent.wait;await route.continue();});
  await page.goto(app.launchUrl);
  const listLoader=page.locator(".pa-conversation-load-list"), historyLoader=page.locator(".pa-conversation-load-history");
  await listLoader.waitFor();assert.equal(await page.locator("#sessions").getAttribute("aria-busy"),"true");
  listed.open();
  const first=page.locator('#sessions button[data-session="ses_one"]'),second=page.locator('#sessions button[data-session="ses_two"]');
  await first.waitFor();
  await listLoader.waitFor({state:"hidden"});
  await first.click();await historyLoader.waitFor();
  assert.equal(await page.locator("#send").isDisabled(),true);
  assert.equal(await page.locator("#messages").getAttribute("aria-busy"),"true");
  await page.screenshot({path:".artifacts/chat-history-loading.png",animations:"disabled"});
  await second.click();
  await page.locator("#messages").getByText("Visible conversation B",{exact:true}).waitFor();
  assert(workflowReads>0);
  await historyLoader.waitFor({state:"hidden"});
  assert.equal(await page.locator("#send").isDisabled(),true);
  assert.equal(await page.locator("#messages").getAttribute("aria-busy"),null);
  const old=page.waitForResponse(r=>r.url().includes("/api/messages?id=ses_one"));
  historyA.open();await old;
  assert.equal(await page.locator("#messages").getByText("Stale conversation A").count(),0);
  workflowB.open();
  await page.locator("#send:enabled").waitFor({state:"attached"});
  recent.open();titles.open();
  await page.locator('#sessions button[data-session="ses_legacy"]').getByText("Inferred legacy title",{exact:true}).waitFor();
  assert(legacyReads>0);assert.equal(promptWrites,0);
  assert.deepEqual(errors,[]);
  console.log("Conversation list paints before legacy titles; explicit latest chat renders before workflow and recency; stale response ignored and send protected");
}finally{
  for(const item of [listed,titles,historyA,workflowB,recent])item.open();
  await browser.close();await app.close();
}
