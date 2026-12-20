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
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:820},colorScheme:'dark'});
  page.setDefaultTimeout(4500);
  await page.goto(app.launchUrl);
  const open=()=>page.locator('#sidebar-settings-open').evaluate(button=>button.click());
  const theme=page.locator('.appearance-theme-original [data-slot="theme-selector"]');
  const radios=theme.getByRole('radio');
  await open();await theme.waitFor();
  assert.equal(await radios.count(),4);
  assert.equal(await page.locator('#appearance-theme-light').isVisible(),false);
  assert.equal(await theme.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  const samples=await radios.evaluateAll(elements=>elements.map(el=>{
    const rect=el.getBoundingClientRect(),css=getComputedStyle(el),label=el.parentElement.querySelector('[data-slot=theme-selector-label]'),labelCss=getComputedStyle(label);
    return {x:rect.x,y:rect.y,w:rect.width,h:rect.height,border:css.borderTopWidth,rings:[...el.children].slice(1).map(node=>getComputedStyle(node).display),textColor:labelCss.color,textSize:parseFloat(labelCss.fontSize)};
  }));
  assert.equal(samples[0].border,'2px');assert.equal(samples[1].border,'1px');
  assert.ok(samples.every(x=>x.textSize>=13&&x.textColor===samples[0].textColor&&x.rings.every(display=>display==='none')));
  assert.ok(samples[0].x-(samples[1].x+samples[1].w)>=13);
  assert.equal(samples[0].y===samples[2].y,width===1440);
  await page.screenshot({path:'.artifacts/farsify-appearance-spaced-'+width+'.png',animations:'disabled'});
  await radios.nth(2).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  assert.equal(await radios.nth(2).getAttribute('aria-checked'),'true');
  await radios.nth(2).press('End');
  assert.notEqual(await page.locator('html').getAttribute('data-theme'),'light');
  await radios.nth(1).click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('paastacode-appearance')).theme),'system');
  const motion=page.locator('.appearance-motion-original [role="switch"]');
  await motion.waitFor();
  assert.equal(await motion.getAttribute('aria-label'),'حرکت رابط');
  assert.equal(await motion.getAttribute('aria-checked'),'true');
  await motion.press('Space');
  assert.equal(await motion.getAttribute('aria-checked'),'false');
  assert.equal(await page.locator('html').getAttribute('data-pref-motion'),'reduce');
  await page.reload();await open();await theme.waitFor();
  assert.equal(await motion.getAttribute('aria-checked'),'false');
  assert.equal(await radios.nth(1).getAttribute('aria-checked'),'true');
  await page.locator('#appearance-reset').click();
  assert.equal(await radios.nth(0).getAttribute('aria-checked'),'true');
  assert.equal(await motion.getAttribute('aria-checked'),'true');
  const settings=page.locator('#sidebar-settings');
  const tab=page.locator('#settings-tab-integrations-open');
  await tab.press('Enter');
  const panel=page.locator('#settings-panel-integrations-open');
  assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),'pa-settings-panel-in');
  assert.equal(await page.locator('#settings-tab-integrations-open').getAttribute('aria-selected'),'true');
  await page.locator('#settings-tab-appearance').press('Enter');
  assert(await settings.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'settings fit viewport');
  await motion.click();assert.equal(await motion.getAttribute('aria-checked'),'false');
  await tab.press('Enter');assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.close();
 }
 const fallback=await browser.newPage();await fallback.route('**/farsify-activity.js',r=>r.abort());
 await fallback.goto(app.launchUrl);await fallback.locator('#sidebar-settings-open').evaluate(button=>button.click());
 await fallback.locator('#appearance-theme-light').click();
 assert.equal(await fallback.locator('html').getAttribute('data-theme'),'light');
 await fallback.locator('#appearance-motion-reduce').click();
 assert.equal(await fallback.locator('html').getAttribute('data-pref-motion'),'reduce');
 await fallback.close();
 console.log("Settings appearance fresh/rereload/reset and fallback passed 320/390/1440");
}finally{await browser.close();await app.close();}
