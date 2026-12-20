import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/stream-ui-state-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const workspace=resolve(".artifacts/stream-ui-repo-"+process.pid);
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
 for(const [width,height,subscription] of [[1440,840],[390,740],[320,600],[390,740,true]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:width===320?"reduce":"no-preference"}),errors=[],requests=[];
  page.setDefaultTimeout(15000);page.on("pageerror",error=>errors.push(String(error)));
  page.on("request",r=>{if(r.url().endsWith("/api/prompt")&&r.method()==="POST")requests.push(r.postDataJSON());});
  await page.route("**/api/diagnostics/provider?*",route=>route.fulfill({json:{retentionHours:24,maxRows:50,rows:[
    {at:Date.now(),model:glm,httpStatus:subscription?400:200,transport:"chat",outcome:subscription?"response":"stream-error",streamEnd:subscription?undefined:"in-band-error",failureCode:subscription?"subscription_request_not_supported":"stream_error",elapsedMs:120,shape:{parsed:true,bytes:4200,tool:2,assistantReasoningContent:0}},
    {at:Date.now()-4000,model:glm,httpStatus:200,transport:"chat",elapsedMs:600,shape:{parsed:true,bytes:1800,tool:1,assistantReasoningContent:0}}
  ]}}));
  await page.goto(app.launchUrl);
  const draft=page.locator("#prompt"),status=page.locator("#activity");
  await draft.waitFor();
  await draft.fill("کار آزمایشی "+width);await draft.press("Enter");
  for(let i=0;!pendingReasoning&&i<100;i++)await new Promise(r=>setTimeout(r,25));
  assert.equal(typeof pendingReasoning,'function');pendingReasoning();pendingReasoning=undefined;
  const [id]=[...active].find(([,busy])=>busy);
  const rows=history.get(id),t=Date.now();
  rows.at(-1).parts.push({id:"prt_read",type:"tool",tool:"read",callID:"call_fixture",state:{status:"completed",output:"fixture tool results"}});
  rows.at(-1).parts.push({id:"prt_bad",type:"tool",tool:"invalid",callID:"call_bad",state:{status:"completed",input:{command:"PRIVATE_FILE_CONTENT"},
    output:"The arguments provided to the tool are invalid: Invalid input for tool write: JSON parsing failed. "+ "PRIVATE_FILE_CONTENT".repeat(900)+" Error message: JSON Parse error: Unterminated string"}});
  rows.at(-1).info.time.completed=t;
  rows.push({info:{id:"msg_fail"+sequence,parentID:"msg_user"+sequence,role:"assistant",modelID:glm,
    time:{created:t,completed:t},error:subscription?{name:"APIError",data:{statusCode:400,responseBody:JSON.stringify({error:{code:"subscription_request_not_supported",message:"PRIVATE_RESPONSE"}})}}:{name:"UnknownError",data:{message:JSON.stringify({message:"جریان پاسخ مدل از سمت ارائه‌دهنده قطع شد؛ هزینه‌ای کم نشد.",type:"stream_error",code:"stream_error"})}}},parts:[]});
  active.set(id,false);
  await status.waitFor({state:"hidden"});
  const errorCard=page.locator("#conversation #messages .message-error.pc-support-card");
  await errorCard.waitFor();
  if(subscription){
    assert.equal(await errorCard.getAttribute("data-kind"),"unsupported");
    assert.match(await errorCard.textContent(),/مسیر اشتراک پاستا/);
    await errorCard.locator("summary").click();
    assert.match(await errorCard.locator(".pc-support-explanation").textContent(),/شرط دقیق را مشخص نکرد/);
    assert.doesNotMatch(await errorCard.textContent(),/PRIVATE_RESPONSE/);
    await errorCard.getByRole("button",{name:"گزارش فنی درخواست",exact:true}).click();
  const report=page.getByRole("dialog",{name:"گزارش درخواست‌های مدل"});
    await report.getByText("HTTP 400",{exact:true}).waitFor();
    assert.equal(requests.length,1);
    assert.deepEqual(errors,[]);
    await page.close();continue;
  }
  assert.ok(await errorCard.evaluate(el=>Math.abs(el.getBoundingClientRect().width-el.closest("#messages").getBoundingClientRect().width)<2&&el.scrollWidth<=el.clientWidth+1));

  await page.getByText("جریان پاسخ مدل کامل نشد",{exact:true}).waitFor();assert.equal(requests.length,1);
  assert.match(await errorCard.textContent(),/مبلغ قطعی این مرحله از پیام خطا مشخص نیست/);
  assert.doesNotMatch(await page.locator("#messages").textContent(),/PRIVATE_FILE_CONTENT|هزینه‌ای کم نشد/);
  assert.equal(await page.locator("#messages").getByText("خواندن فایل",{exact:true}).count(),1);
  const invalid=page.locator("#messages details.tool").filter({hasText:"ورودی نامعتبر ابزار"});
  assert.equal(await invalid.getAttribute("data-status"),"error");
  await invalid.locator("summary").click();
  assert.match(await invalid.textContent(),/ورودی ابزار نیمه‌کاره رسید/);
  await page.getByRole("button",{name:"گزارش فنی درخواست",exact:true}).click();
  const report=page.getByRole("dialog",{name:"گزارش درخواست‌های مدل"});
  await report.getByText("سرویس داخل جریان خطا گزارش کرد",{exact:true}).waitFor();
  await report.getByText("از وضعیت جریان قابل تشخیص نیست",{exact:true}).waitFor();
  await report.getByRole("button",{name:"فقط خطاها",exact:true}).click();
  assert.equal(await report.locator(".pc-diag-card").count(),1);
  assert.equal(requests.length,1);
  await report.press("Escape");await report.waitFor({state:"hidden"});
  await draft.fill("Keep this unsent draft");
  await errorCard.getByRole("button",{name:"ادامه از آخرین وضعیت",exact:true}).click();
  const confirm=page.locator("#pa-stream-recovery");
  await confirm.waitFor();
  assert.match(await confirm.textContent(),/ممکن است هزینه داشته باشد/);
  await confirm.getByRole("button",{name:"انصراف",exact:true}).click();
  await confirm.waitFor({state:"hidden"});
  assert.equal(requests.length,1,"Opening or cancelling must not send a request");
  if(width===390){
    await errorCard.getByRole("button",{name:"ادامه از آخرین وضعیت",exact:true}).click();
    const res=page.waitForResponse(item=>item.url().endsWith("/api/prompt")&&item.request().postDataJSON().resumeStream===true);
    await confirm.getByRole("button",{name:"تأیید و ادامه",exact:true}).click();
    assert.equal((await res).status(),200);
    assert.equal(requests.length,2);
    assert.equal(requests[1].expectedFailure,"msg_fail"+sequence);
    assert.deepEqual(requests[1].attachments,[]);
    assert.equal(await draft.inputValue(),"Keep this unsent draft");
    active.set(id,false);pendingReasoning=undefined;
  }
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log("Integrated stream failure and malformed-tool recovery UI passed at 320/390/1440");
}finally{await browser.close();await app.close();}
