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
  const page=await browser.newPage({viewport:{width,height:width===320?495:820},reducedMotion:width===320?'reduce':'no-preference'});
  page.setDefaultTimeout(7500);
  let mode='review',fail=true;const changes=[];
  await page.route('**/api/access',route=>{
   if(route.request().method()!=='POST')return route.continue();
   const requested=route.request().postDataJSON().mode;changes.push(requested);
   if(fail){fail=false;return route.fulfill({status:403,json:{error:'fixture denied'}});}
   mode=requested;return route.fulfill({json:{mode}});
  });
  await page.route('**/api/state',async route=>{
   const response=await route.fetch(),json=await response.json();json.accessMode=mode;
   return route.fulfill({response,json});
  });
  await page.goto(app.launchUrl);
  const control=page.locator('#farsify-composer-access [role="combobox"]'),native=page.locator('#access-mode');
  await control.waitFor();assert.ok(await native.isHidden());
  assert.equal(await control.getAttribute('aria-describedby'),'access-description');
  const pick=async index=>{
   await control.press('Enter');const items=page.locator('#farsify-composer-access [role="option"]');
   await items.nth(index).waitFor();
   const popup=page.locator('#farsify-composer-access .glide-select__menu:popover-open');
   await popup.waitFor();
   assert.ok(await popup.evaluate(menu=>{
     const r=menu.getBoundingClientRect(),composer=menu.closest('#composer').getBoundingClientRect();
     const option=menu.querySelector('[role=option]'),o=option.getBoundingClientRect();
     return r.top<composer.top && r.left>=0 && r.right<=innerWidth &&
       Boolean(document.elementFromPoint(o.left+o.width/2,o.top+o.height/2)?.closest('[role=option]'));
   }), "the menu remains visible and clickable beyond the clipped composer");

   const rect=await items.nth(index).boundingBox();assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=width);
   await items.nth(index).click();
  };
  await pick(1);
  await page.getByText('fixture denied',{exact:true}).waitFor(); assert.equal(await native.inputValue(),'review');
  await pick(1);
  await page.locator('#access-toast').waitFor();
  assert.equal(await native.inputValue(),'full');
  await page.locator('#access-toast-close').focus();await page.locator('#access-toast-close').press('Enter');
  await page.waitForFunction(()=>document.querySelector('#farsify-composer-access [role=combobox]')===document.activeElement);
  await pick(0);
  await page.waitForFunction(()=>document.querySelector('#access-mode').dataset.mode==='review');
  assert.deepEqual(changes,['full','full','review']);
  await page.close();
 }
 const fallback=await browser.newPage();await fallback.route('**/farsify-activity.js',r=>r.abort());
 await fallback.goto(app.launchUrl);await fallback.locator('#access-mode').waitFor();
 assert.equal(await fallback.locator('#farsify-composer-access').count(),0);
 await fallback.close();
 console.log("GlideSelect live composer: synthetic backend deny/restore, full, review and focus fallback passed at 320/1440");
}finally{await browser.close();await app.close();}
