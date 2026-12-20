
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
const workspace=resolve(".artifacts/chat-draft-"+process.pid);
await mkdir(workspace,{recursive:true});
process.env.PAASTACODE_HOME=resolve(".artifacts/chat-draft-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:[{id:"fixture",name:"Fixture",input_modalities:["text"],supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}}},async request(){throw Error("unexpected external call");}};
const sessions=[
 {id:"ses_empty",title:"New session",directory:workspace,time:{updated:1}},
 {id:"ses_old",title:"New chat",directory:workspace,time:{updated:2}},
 {id:"ses_files",title:"New session",directory:workspace,time:{updated:3}},
 {id:"ses_named",title:"Existing named chat",directory:workspace,time:{updated:4}},
];
const user=(id,parts)=>[{info:{id:"msg_"+id,role:"user",time:{created:1}},parts}];
const history={
 ses_empty:[],
 ses_old:user("old",[{type:"text",text:"История старого разговора"}]),
 ses_files:user("files",[{type:"file",mime:"image/png",filename:"fixture.png",url:"data:image/png;base64,AA=="}]),
 ses_named:user("named",[{type:"text",text:"Existing named chat"}])
};
let created=0,dispatched=0,rejected=false,mutationDeletes=0;
const runtime={url:"http://127.0.0.1:1",async start(){},async stop(){},async call(route,options={}){
  if(route==="/session"&&options.method==="POST"){
    const id="ses_draft"+(++created),item={id,title:options.body.title,directory:workspace,time:{updated:100+created}};
    sessions.push(item);history[id]=[];return structuredClone(item);
  }
  if(route==="/session")return structuredClone(sessions);
  if(route==="/session/status")return {};
  if(route==="/permission")return [];
  const item=sessions.find(i=>route.split("/")[2]===i.id);
  if(!item)return [];
  if(route.endsWith("/message"))return structuredClone(history[item.id]);
  if(route.endsWith("/prompt_async")){
    if(rejected)throw Error("A rejected mock dispatch");
    dispatched++;history[item.id]=user(item.id,options.body.parts);item.time.updated++;
    return null;
  }
  if(options.method==="PATCH")Object.assign(item,options.body);
  if(options.method==="DELETE")mutationDeletes++;
  return structuredClone(item);
}};
let app=await startServer({workspace,auraCanary:false,account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const headers=()=>({Authorization:"Bearer "+app.capability,"Content-Type":"application/json"});
const get=path=>fetch(app.url+"/api/"+path,{headers:headers()}).then(response=>response.json());
try{
  const page=await browser.newPage({viewport:{width:1440,height:840}}),errors=[];
  page.setDefaultTimeout(7500);page.on("pageerror",error=>errors.push(String(error)));
  await page.goto(app.launchUrl);
  const old=page.locator('#sessions [data-session="ses_old"]'),empty=page.locator('#sessions [data-session="ses_empty"]');
  await old.getByText("История старого разговора",{exact:true}).waitFor();
  await page.locator('#sessions [data-session="ses_files"]').waitFor();
  assert.equal(await empty.count(),0);
  assert(!((await get("sessions")).some(s=>s.id==="ses_empty")));
  assert(!((await get("project-chats")).chats.some(s=>s.id==="ses_empty")));
  assert(!((await get("project-chats?id=ses_empty")).chats.length));
  const blank=page.locator("#new");
  await blank.click();await blank.click();await blank.click();
  assert.equal(created,0);
  assert.equal(await page.locator('#sessions button[data-session]').count(),3);
  assert.equal(await page.locator('#sessions [aria-current=true]').count(),0);
  await page.locator("#manage-sessions").click();
  await old.click();
  assert.equal(await old.getAttribute("aria-pressed"),"true");
  await page.locator("#manage-sessions").click();
  rejected=true;
  const prompt=page.locator("#prompt");
  await prompt.fill("First rejected fixture request");
  const failed=page.waitForResponse(r=>r.url().endsWith("/api/prompt")&&r.request().method()==="POST");
  await prompt.press("Enter");
  assert.notEqual((await failed).status(),200);
  assert.equal(created,1);
  assert(!((await get("sessions")).some(s=>s.id==="ses_draft1")));
  assert(!((await get("project-chats")).chats.some(s=>s.id==="ses_draft1")));
  assert.equal(await prompt.inputValue(),"First rejected fixture request");
  rejected=false;
  await prompt.fill("First real fixture message");
  await prompt.press("Enter");
  const committed=page.locator('#sessions button[data-session="ses_draft1"]');
  await committed.getByText("First real fixture message",{exact:true}).waitFor();
  assert.equal(created,1);assert.equal(dispatched,1);
  assert(await page.locator('#messages').getByText("First real fixture message",{exact:true}).isVisible()||await committed.isVisible());
  assert.equal(await committed.getAttribute("aria-current"),"true");
  await page.reload();await committed.waitFor();
  assert.equal(await empty.count(),0);assert.equal(mutationDeletes,0);assert.deepEqual(errors,[]);
  const failedDraft=await fetch(app.url+"/api/sessions",{method:"POST",headers:headers(),body:JSON.stringify({deferListing:true})});
  assert.equal(failedDraft.status,200);
  const leftover=await failedDraft.json();
  sessions.find(item=>item.id===leftover.id).title="Previously attempted title";
  await page.close();
  await app.close();app=await startServer({workspace,auraCanary:false,account,runtime});
  await get("state");
  const afterRestart=await get("sessions");
  assert(afterRestart.some(item=>item.id==="ses_draft1"));
  assert(!afterRestart.some(item=>item.id===leftover.id));
  assert.equal(mutationDeletes,0);
  console.log("New is local draft only, old blanks hidden in both lists, file-only/real chats kept, rejected draft hidden, accepted first send registered once");
}finally{await browser.close();await app.close();}
