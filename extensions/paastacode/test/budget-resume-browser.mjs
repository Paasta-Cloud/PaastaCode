import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/budget-resume-"+process.pid);
const {startServer}=await import("../src/server.mjs");
let status,aborts=0,prompts=[];
const messages=[],session={id:"ses_fixture",title:"Fixture",directory:process.cwd()};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,opts={}){
  if(path==="/session")return opts.method==="POST"?session:[session];
  if(path==="/session/status")return status?{[session.id]:status}:{};
  if(path==="/permission")return [];
  if(path.endsWith("/message"))return messages;
  if(path.endsWith("/abort")){aborts++;return true;}
  if(path.endsWith("/prompt_async")){
    prompts.push(opts.body);
    const n=prompts.length;
    messages.push({info:{id:"msg_"+n,role:"user"},parts:opts.body.parts});
    if(n===1){
      status={type:"retry",next:Date.now()+10000};
      messages.push({info:{id:"msg_working",role:"assistant"},parts:[{type:"tool",tool:"read",callID:"call_live",state:{status:"running",title:"Reading src/index.js",input:{}}}]});
    }
    return null;
  }
  return session;
}};
const models=[["professional","Fixture Pro",100],["economy","Fixture Flash",20],["vision-alt","Fixture Vision",200]].map(([id,name,rate])=>({id,name,input_modalities:id==="economy"?["text"]:["text","image"],supported_parameters:["tools"],input_toman_per_million:rate,output_toman_per_million:rate*3}));
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},
  async context(){return {account:{id:"fixture",tenantId:"fixture",balanceToman:900000},coding:{mode:"subscription",active:true},features:{taskBudgets:true},models};},
  async taskBudget(){return {started:true,usedToman:12000,reservedToman:1000,remainingToman:38000};}};
const app=await startServer({account,runtime});
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
const page=await browser.newPage({viewport:{width:390,height:820}});
const posts=[],errors=[],budgetCalls=[];
page.on("request",r=>{if(/api\/(project\/budget|workflow)/.test(r.url())&&r.method()==="POST")budgetCalls.push(r.url());});
page.on("pageerror",error=>{errors.push(String(error));console.error(error);});
page.on("request",r=>{if(r.url().endsWith("/api/prompt")&&r.method()==="POST")posts.push(r.postDataJSON());});
await page.addInitScript(()=>{window.paastacodeDesktop={github:async action=>action==="status"?"connected":"blocked"};});
try{
  await page.goto(app.launchUrl);
  const model=page.locator("#model"),draft=page.locator("#prompt");
  await model.locator('option[value="professional"]').waitFor({state:"attached"});
  assert.equal(posts.length,0);
  await model.evaluate(el=>{el.value="professional";el.dispatchEvent(new Event("change",{bubbles:true}));});
  await draft.fill("Fix the fixture UI");
  await page.locator("#farsify-composer-send button").click();
  await page.locator('#messages [data-message="msg_working"] details[data-status="running"]').waitFor({timeout:7500});
  assert.doesNotMatch(await page.locator("#activity").innerText(),/درخواست بعدی|تلاش دوباره/);
  status=undefined;
  messages[messages.length-1]={info:{id:"msg_working",role:"assistant",time:{completed:Date.now()},error:{data:{message:"بودجهٔ این تسک: پاستا رزروِ درخواست بعدی را تأیید نکرد."}}},parts:[]};
  const manage=page.getByRole("button",{name:"ادامه بدون سقف داخلی",exact:true});
  await manage.click();
  const dialog=page.locator("#budget-editor[open]");
  await dialog.waitFor();
  assert.doesNotMatch(await dialog.innerText(),/38,000/);
  const apply=dialog.getByRole("button",{name:"ادامه با همین پیوست‌ها"});
  assert(await apply.isEnabled(),"legacy budget block can be recovered with the same model");
  await dialog.getByRole("combobox").selectOption("economy");
  assert(await apply.isEnabled(),"different model does not require more budget");
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  if(process.env.PAASTACODE_VISUAL)await page.screenshot({path:".artifacts/budget-resume-mobile.png",animations:"disabled"});
  await apply.click();
  await page.waitForFunction(()=>document.querySelector("#model").value==="economy");
  for(let i=0;i<80&&prompts.length<2;i++)await new Promise(r=>setTimeout(r,75));
  assert.equal(prompts.length,2);
  assert.equal(posts[1].budgetToman,undefined);
  assert.equal(posts[0].budgetToman,undefined);
  assert.equal(prompts[1].model.modelID,"economy");
  assert.equal(aborts,0,"resuming after budget failure never aborts a live session");
  await page.locator('#farsify-composer-send[data-composer-action="send"] button').waitFor();
  await model.evaluate(el=>{el.value="professional";el.dispatchEvent(new Event("change",{bubbles:true}));});
  const image=await readFile(new URL("../desktop/icon.png",import.meta.url));
  await page.locator("#attachment-files").setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:image});
  await page.getByRole("button",{name:"حذف پیوست fixture.png"}).waitFor();
  await draft.fill("Read this screenshot");
  await page.locator("#farsify-composer-send button").click();
  for(let i=0;i<80&&prompts.length<3;i++)await new Promise(r=>setTimeout(r,75));
  assert.equal(prompts.length,3);
  assert(prompts[2].parts.some(p=>p.type==="file"));
  messages.push({info:{id:"msg_provider",role:"assistant",time:{completed:Date.now()},error:{data:{statusCode:400,message:"سهمیه هنوز باقی است، اما برای رزرو حداکثر مصرف کافی نیست."}}},parts:[]});
  await page.getByRole("button",{name:"ادامه با مدل دیگر",exact:true}).click();
  await page.getByRole("heading",{name:"ادامه با مدل دیگر"}).waitFor();
  const select=dialog.getByRole("combobox");
  assert.deepEqual(await select.locator("option").evaluateAll(els=>els.map(el=>el.value)),["","vision-alt"]);
  assert.equal(await dialog.locator(".budget-values").count(),0);
  assert.equal(posts.length,3,"Opening recovery never sends any request");
  await select.selectOption("vision-alt");
  if(process.env.PAASTACODE_VISUAL)await page.screenshot({path:".artifacts/provider-recovery-mobile.png",animations:"disabled"});
  await dialog.getByRole("button",{name:"ادامه با همین پیوست‌ها"}).click();
  for(let i=0;i<80&&prompts.length<4;i++)await new Promise(r=>setTimeout(r,75));
  assert.equal(prompts.length,4);
  assert.equal(posts[3].budgetToman,undefined);
  assert.equal(posts[2].budgetToman,undefined);
  assert.equal(posts[3].resumeProvider,true);
  assert.equal(prompts[3].model.modelID,"vision-alt");
  assert.equal(aborts,0);
  assert.equal(await page.locator('article.user img').count(),1);
  messages.push({info:{id:"msg_provider_again",role:"assistant",time:{completed:Date.now()},error:{data:{statusCode:400,message:"سهمیه هنوز باقی است، اما برای رزرو حداکثر مصرف کافی نیست."}}},parts:[]});
  await page.getByRole("button",{name:"ادامه با مدل دیگر",exact:true}).click();
  await dialog.waitFor();
  assert.deepEqual(await dialog.getByRole("combobox").locator("option").evaluateAll(els=>els.map(el=>el.value)),["","professional"]);
  assert.equal(posts.length,4,"a second failure never retries automatically");
  await dialog.getByRole("button",{name:"بستن",exact:true}).click();

  const bridge=()=>fetch(app.url+"/api/engine-budget?id="+session.id,{headers:{Authorization:"Bearer "+app.capability}}).then(r=>r.json());
  assert.deepEqual(await bridge(),{});
  await page.getByRole("button",{name:"ادامه با پاسخ کوتاه‌تر",exact:true}).click();
  await dialog.getByRole("heading",{name:"ادامه با پاسخ کوتاه‌تر"}).waitFor();
  assert.equal(posts.length,4,"opening an opt-in shorter response never dispatches anything");
  await dialog.getByRole("button",{name:"ادامه با همین مدل",exact:true}).click();
  for(let i=0;i<80&&prompts.length<5;i++)await new Promise(r=>setTimeout(r,75));
  assert.equal(prompts.length,5);
  assert.equal(posts[4].model,"vision-alt");
  assert.equal(posts[4].resumeCompact,true);
  assert.equal(posts[4].budgetToman,undefined);
  assert.deepEqual(await bridge(),{maxOutputTokens:2048});
  assert.equal(aborts,0);
  await page.locator('#farsify-composer-send[data-composer-action="send"] button').waitFor();
  await draft.fill("A new full response");
  await page.locator("#farsify-composer-send button").click();
  for(let i=0;i<80&&prompts.length<6;i++)await new Promise(r=>setTimeout(r,75));
  assert.equal(prompts.length,6);
  assert.deepEqual(await bridge(),{},"new prompt no longer has the opt-in compact response setting");


  assert.deepEqual(errors,[]);
  assert.deepEqual(budgetCalls,[]);
  assert.equal(await page.locator("#project-budget-setup,#task-budget-controls,#settings-tab-budget").count(),0);
  console.log("Ordinary prompting has no per-task budget; legacy and provider recovery never retry automatically or abort, and preserve attachment compatibility.");
}finally{await browser.close();await app.close();}

