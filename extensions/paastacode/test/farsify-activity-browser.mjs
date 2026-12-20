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
 for(const [width,height] of [[1440,840],[390,740],[320,600]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:width===320?"reduce":"no-preference"}),errors=[],requests=[];
  page.setDefaultTimeout(15000);page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.url().endsWith("/api/prompt")&&r.method()==="POST")requests.push(r.postDataJSON());});
  await page.route("**/api/diagnostics/provider?*",route=>route.fulfill({json:{retentionHours:24,maxRows:50,rows:[
    {at:Date.now(),model:glm,httpStatus:400,transport:"chat",elapsedMs:120,failureCode:"provider_rejected",failureParam:null,shape:{parsed:true,bytes:4200,tool:2,assistantReasoningContent:0}},
    {at:Date.now()-4000,model:glm,httpStatus:200,transport:"chat",elapsedMs:600,shape:{parsed:true,bytes:1800,tool:1,assistantReasoningContent:0}}
  ]}}));
  await page.goto(app.launchUrl);
  const draft=page.locator("#prompt"),status=page.locator("#activity");
  await draft.waitFor();
  await draft.fill("کار آزمایشی "+width);await draft.press("Enter");
  const loader=status.locator(".lattice-loader");
  await loader.waitFor();
  assert.equal(await loader.locator(".lattice-loader__run .lattice-loader__cell").count(),9);
  assert.equal(await loader.locator(".lattice-loader__timer").count(),0);
  assert.equal(await loader.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  assert.equal(await loader.locator(".lattice-loader__run .lattice-loader__cell").first().evaluate(el=>getComputedStyle(el).animationName),width===320?"none":"lattice-on");
  await page.screenshot({path:".artifacts/farsify-lattice-"+width+".png",animations:"disabled"});
  for(let i=0;!pendingReasoning&&i<100;i++)await new Promise(r=>setTimeout(r,25));
  assert.equal(typeof pendingReasoning,'function');pendingReasoning();pendingReasoning=undefined;
  await status.locator(".thought-line").waitFor();
  assert.equal(await loader.count(),0);
  await status.locator(".thought-line [role=status]").filter({hasText:"در حال فکر کردن…"}).waitFor();
  assert.equal(await page.locator("#thread-state,#workflow-summary").evaluateAll(nodes=>nodes.filter(node=>!node.hidden).length),0);
  assert.equal(await status.locator("#activity-fallback").isVisible(),false);
  assert.equal(await status.locator(".thought-line").evaluate(node=>node.scrollWidth<=node.clientWidth),true);
  assert.equal(await status.locator(".thought-line [data-shimmer]").count()>0,width!==320);
  await page.screenshot({path:".artifacts/farsify-thought-"+width+".png",animations:"disabled"});
  const [id]=[...active].find(([,busy])=>busy);
  const rows=history.get(id),t=Date.now();
  rows.at(-1).parts.push({id:"prt_read",type:"tool",tool:"read",callID:"call_fixture",state:{status:"completed",output:"fixture tool results"}});
  rows.at(-1).info.time.completed=t;
  rows.push({info:{id:"msg_fail"+sequence,parentID:"msg_user"+sequence,role:"assistant",modelID:glm,
    time:{created:t,completed:t},error:{name:"APIError",data:{statusCode:400,isRetryable:false,responseBody:'{"error":{"code":"provider_rejected","type":"provider_rejected"}}'}}},parts:[]});
  active.set(id,false);
  await status.waitFor({state:"hidden"});
  const errorCard=page.locator("#conversation #messages .message-error.pc-support-card");
  await errorCard.waitFor();
  assert.ok(await errorCard.evaluate(el=>Math.abs(el.getBoundingClientRect().width-el.closest("#messages").getBoundingClientRect().width)<2&&el.scrollWidth<=el.clientWidth+1));

  await page.getByText("سرویس مدل ادامهٔ درخواست را نپذیرفت",{exact:true}).waitFor();assert.equal(requests.length,1);
  await page.getByRole("button",{name:"گزارش فنی درخواست",exact:true}).click();
  const report=page.getByRole("dialog",{name:"گزارش درخواست‌های مدل"});
  await report.getByText("HTTP 400",{exact:true}).waitFor();
  await report.getByText("تفاوت با درخواست قبلی همین مدل",{exact:true}).waitFor();
  assert.equal(await report.getByText("سرویس مشخص نکرد",{exact:true}).count(),1);
  assert.equal(await report.locator(".pc-diag-card[open]").count(),1);
  await report.getByRole("button",{name:"فقط خطاها",exact:true}).click();
  assert.equal(await report.locator(".pc-diag-card").count(),1);
  await report.getByRole("button",{name:"همه",exact:true}).click();
  if(width===390)await page.screenshot({path:".artifacts/farsify-provider-report-390.png",animations:"disabled"});
  assert.equal(requests.length,1);
  await report.getByRole("button",{name:"بستن"}).click();
  await page.getByRole("button",{name:"ادامه با مدل دیگر",exact:true}).click();
  const select=page.getByRole("combobox",{name:"مدل برای ادامه"});
  await select.waitFor();assert.deepEqual(await select.locator("option").evaluateAll(nodes=>nodes.map(node=>node.value)),["",alternate]);
  assert.equal(requests.length,1);
  await page.getByRole("dialog",{name:"ادامه با مدل دیگر"}).getByRole("button",{name:"بستن"}).click();
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("Integrated Farsify activity and HTTP 400 recovery UI passed at 320/390/1440");
}finally{await browser.close();await app.close();}
