import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/farsify-ui-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/farsify-ui-repo-"+process.pid);
await mkdir(workspace,{recursive:true});
const glm="z-ai/glm-5.3-flash",alternate="fixture-alternate";
const rows=[glm,alternate].map(id=>({id,name:id===glm?"GLM 5.3 Flash":"Fixture Alternate",input_modalities:["text"],
  supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}));
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"local",tenantId:"test-fixture",name:"Fixture"},coding:{mode:"payg"},models:rows,features:{}};},
  async request(){throw Error("unexpected external call");}};
const sessions=new Map(),history=new Map(),active=new Map();let sequence=0,pendingReasoning;
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
  if(path==="/session"&&opts.method==="POST"){const id="ses_"+(++sequence),value={id,directory:workspace,title:"گفتگوی آزمایشی"};sessions.set(id,value);history.set(id,[]);return value;}
  if(path==="/session")return [...sessions.values()];
  if(path==="/session/status")return Object.fromEntries([...active].filter(([,busy])=>busy).map(([id])=>[id,{type:"busy"}]));
  const found=/^\/session\/(ses_\w+)(.*)$/.exec(path);
  if(!found)return [];
  const [,id,suffix]=found;
  if(suffix==="/message")return history.get(id)||[];
  if(suffix==="/prompt_async"){
    active.set(id,true);const t=Date.now();
    history.get(id).push({info:{id:"msg_user"+sequence,role:"user",time:{created:t}},parts:opts.body.parts});
    const addReasoning=()=>history.get(id).push({info:{id:"msg_note"+sequence,parentID:"msg_user"+sequence,role:"assistant",modelID:glm,time:{created:t}},
        parts:[{id:"prt_reason",type:"reasoning",text:"مرحلهٔ آزمایشی بررسی"}]});
    pendingReasoning=addReasoning;
    return {};
  }
  if(!suffix)return sessions.get(id);
  return [];
}};
const app=await startServer({account,runtime,workspace,auraCanary:false});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});

try{
 for(const width of [320,1440]){
  const page=await browser.newPage({viewport:{width,height:820},reducedMotion:width===320?'reduce':'no-preference'});
  page.setDefaultTimeout(6500);
  await page.goto(app.launchUrl);
  const zone=page.locator('#attachments'),count=page.locator('#prompt-plus .pc-file-count'),original=count.locator('.pc-file-count-original');
  await page.locator('#prompt-plus').waitFor();
  const files=['one.txt','two.txt'].map(name=>({name,mimeType:'text/plain',buffer:Buffer.from('fixture '+name)}));
  await page.locator('#attachment-files').setInputFiles(files);
  await original.waitFor();
  assert.equal(await count.getAttribute('aria-hidden'),'true');
  assert.equal(await zone.locator('.attachment').count(),2);
  assert.equal(await count.locator(':scope > span[hidden]').textContent(),'2');
  await zone.locator('.pc-attachment-remove').first().click();
  assert.equal(await zone.locator('.attachment').count(),1);
  assert.equal(await count.locator(':scope > span[hidden]').textContent(),'1');
  await zone.locator('.pc-attachment-remove').click();
  assert.equal(await zone.locator('.attachment').count(),0);
  assert.equal(await original.count(),0);
  assert.ok(await count.isHidden());
  await page.close();
 }
 const page=await browser.newPage();await page.route('**/farsify-activity.js',r=>r.abort());
 await page.goto(app.launchUrl);await page.locator('#prompt-plus').waitFor();
 await page.locator('#attachment-files').setInputFiles({name:'one.txt',mimeType:'text/plain',buffer:Buffer.from('fixture')});
 const fallback=page.locator('#prompt-plus .pc-file-count');await fallback.waitFor();
 assert.equal(await fallback.innerText(),'1');assert.equal(await fallback.locator('.pc-file-count-original').count(),0);
 await page.close();
 console.log("Attachment Counter: add, remove, clear and module fallback passed at 320/1440");
}finally{await browser.close();await app.close();}
