import {diagnosticZip,noisyPng} from "./attachment-fixtures.mjs";
import {openAgents,closeAgents} from "./open-agent-page.mjs";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir,readFile} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/composer-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const sessions=[],messages=new Map(),prompts=[];let busy=false;
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options={}){
  if(path==="/session"){if(options.method==="POST"){const session={id:"ses_"+(sessions.length+1),title:options.body.title,directory:process.cwd()};sessions.push(session);messages.set(session.id,[]);return session;}return sessions;}
  if(path==="/session/status")return busy?{[sessions.at(-1)?.id]:{type:"busy"}}:{};
  if(path==="/permission")return [];
  const id=path.split("/")[2];if(path.endsWith("/message"))return messages.get(id);
  if(path.endsWith("/abort")){busy=false;return true;}
  if(path.endsWith("/prompt_async")){prompts.push(options.body);messages.get(id).push({info:{id:"msg_"+prompts.length,role:"user"},parts:options.body.parts});return null;}
  return sessions.find(s=>s.id===id);
}};
const account={origin:"https://example.test",credentials:{token:"synthetic",aiKey:"synthetic"},async context(){return {account:{id:"synthetic",tenantId:"synthetic"},models:[{id:"professional",name:"Paasta DeepSeek V4 Flash · 🇮🇷 میزبانی ایران",input_modalities:["text","image"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300},{id:"economy",name:"GLM-5.3-Flash",input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30}]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on("pageerror",error=>errors.push(error.message));
await page.addInitScript(()=>{window.paastacodeDesktop={transcribe:async()=>"",allowVoice:async()=>false};});
const wait=async count=>{for(let i=0;i<60&&prompts.length<count;i++)await page.waitForTimeout(100);assert.equal(prompts.length,count);await page.waitForFunction(()=>{const send=document.querySelector("#send");return !send.disabled&&send.dataset.composerAction==="send";});};
try{
  await page.goto(app.launchUrl);await page.locator("#agent-page-open").waitFor();await openAgents(page);await page.locator("#model-settings summary").click();await page.locator("#workflow-phase").selectOption("build");await page.locator("#model-settings summary").click();await closeAgents(page);
  await page.locator("#prompt").fill("سطر اول");await page.locator("#prompt").press("Shift+Enter");assert.equal(await page.locator("#prompt").inputValue(),"سطر اول\n");assert.equal(prompts.length,0);
  await page.locator("#prompt").dispatchEvent("keydown",{key:"Enter",isComposing:true});assert.equal(prompts.length,0);
  await page.locator("#attachment-files").setInputFiles({name:"sample.ts",mimeType:"text/plain",buffer:Buffer.from("export const sentinel = 'سلام';")});await page.getByRole("button",{name:"حذف پیوست sample.ts"}).waitFor();
  await page.locator("#prompt").press("Enter");await wait(1);assert(prompts[0].parts.some(part=>part.text?.includes("export const sentinel")));assert.equal(await page.locator("#attachments").textContent(),"");
  await page.locator("#attachment-files").setInputFiles({name:"binary.zip",mimeType:"application/zip",buffer:Buffer.from([0,1,2])});await page.getByRole("button",{name:"حذف پیوست binary.zip"}).waitFor();await page.locator("#prompt").fill("فایل را بخوان");await page.locator("#prompt").press("Enter");await page.waitForFunction(()=>document.querySelector("#notice").textContent.includes("ZIP قابل خواندن نیست"));assert.equal(prompts.length,1);assert.equal(await page.locator("#prompt").inputValue(),"فایل را بخوان");await page.getByRole("button",{name:"حذف پیوست binary.zip"}).click();
  await page.locator("#attachment-files").setInputFiles({name:"broken.png",mimeType:"image/png",buffer:Buffer.from("invalid image")});await page.waitForFunction(()=>document.querySelector("#notice").textContent.includes("قابل خواندن نیست"));assert.equal(await page.locator("#attachments").textContent(),"");assert.equal(prompts.length,1);
  const png=await readFile(new URL("../desktop/icon.png",import.meta.url));
  await page.evaluate(bytes=>{const data=new DataTransfer();data.items.add(new File([new Uint8Array(bytes)],"screen.png",{type:"image/png"}));document.querySelector("#prompt").dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));},[...png]);await page.getByRole("button",{name:"حذف پیوست screen.png"}).waitFor();await page.locator("#model").selectOption("economy");await page.locator("#prompt").press("Enter");await page.waitForFunction(()=>document.querySelector("#notice").textContent.includes("مدل انتخاب‌شده"));assert.equal(prompts.length,1);await page.locator("#model").selectOption("professional");await page.locator("#prompt").press("Enter");await wait(2);assert(prompts[1].parts.some(part=>part.type==="file"&&part.mime==="image/png"));
  await page.evaluate(()=>{const data=new DataTransfer();data.items.add(new File(["dragged-source-sentinel"],"drop.txt",{type:"text/plain"}));document.querySelector("#composer").dispatchEvent(new DragEvent("drop",{dataTransfer:data,bubbles:true,cancelable:true}));});await page.getByRole("button",{name:"حذف پیوست drop.txt"}).waitFor();await page.locator("#prompt").fill("");await page.locator("#prompt").press("Enter");await wait(3);assert(prompts[2].parts.some(part=>part.text?.includes("dragged-source-sentinel")));

  const archive=diagnosticZip([["reports/connection.log","Last error: capture-check"]]);
  await page.locator("#attachment-files").setInputFiles([
    {name:"logs.zip",mimeType:"application/zip",buffer:archive},
    ...Array.from({length:11},(_,i)=>({name:"logs-"+i+".zip",mimeType:"application/zip",buffer:diagnosticZip([["test.log","browser-batch-"+i+"-ok"]])}))
  ]);
  await page.getByRole("button",{name:"حذف پیوست logs.zip"}).waitFor();
  const big=noisyPng();assert(big.length>4*1024*1024&&big.length<6*1024*1024);
  await page.locator("#attachment-files").setInputFiles({name:"large-image.png",mimeType:"image/png",buffer:big});
  await page.getByRole("button",{name:"حذف پیوست large-image.png"}).waitFor();
  assert.equal(await page.locator(".attachments img").count(),1);
  assert.equal(await page.locator(".attachments .attachment").count(),13);
  await page.waitForFunction(()=>document.querySelector(".attachments img")?.naturalWidth>0);
  await page.screenshot({path:".artifacts/attachment-zip-large-image.png"});
  await page.locator("#prompt").fill("Read the test log and image");await page.locator("#prompt").press("Enter");await wait(4);
  assert(prompts[3].parts.some(p=>p.synthetic&&p.text.includes("Last error: capture-check")));
  for(let i=0;i<11;i++)assert(prompts[3].parts.some(p=>p.synthetic&&p.text.includes("browser-batch-"+i+"-ok")));
  const image=prompts[3].parts.find(p=>p.type==="file");
  assert(image?.mime==="image/webp"&&image.url.length<2*1024*1024+100);
  const sent=page.locator('article.user[data-message="msg_4"] .pc-message-files');
  await sent.waitFor();
  assert.equal(await sent.locator(".attachment").count(),13);
  assert.equal(await sent.locator(".attachment:visible").count(),6);
  await sent.getByRole("button",{name:"7 پیوست دیگر"}).click();
  assert.equal(await sent.locator(".attachment:visible").count(),13);
  await sent.getByRole("button",{name:"نمایش کمتر"}).click();
  assert.equal(await sent.locator(".attachment:visible").count(),6);
  assert(!((await page.locator('article.user[data-message="msg_4"]').innerText()).includes("پیوست ZIP:")));
  await page.waitForFunction(()=>document.querySelector('article.user[data-message="msg_4"] .pc-message-files img')?.naturalWidth>0);
  const thumb=sent.getByRole("button",{name:"دیدن تصویر large-image.png"});
  await thumb.click();const lightbox=page.locator(".pc-attachment-lightbox[open]");
  await lightbox.waitFor();await page.waitForFunction(()=>document.querySelector(".pc-attachment-lightbox img")?.naturalWidth>0);
  await page.keyboard.press("Escape");await lightbox.waitFor({state:"detached"});
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:860});
    assert(await sent.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await sent.scrollIntoViewIfNeeded();
    await page.screenshot({path:".artifacts/sent-attachment-cards-"+width+".png",animations:"disabled"});
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.locator("#attachment-files").setInputFiles({name:"pending.txt",mimeType:"text/plain",buffer:Buffer.from("pending")});await page.getByRole("button",{name:"حذف پیوست pending.txt"}).waitFor();
  let saveRequests=0;page.on("request",r=>{if(new URL(r.url()).pathname==="/api/save"&&r.method()==="POST")saveRequests++;});
  await page.waitForFunction(()=>!document.querySelector("#save").disabled);
  const projectSummary=page.locator("#project-actions>summary");
  await projectSummary.click();await page.locator("#save").click();
  await page.locator("#save-dialog[open]").waitFor();
  assert.equal(await page.locator("#project-actions").evaluate(el=>el.open),false);
  await page.keyboard.press("Escape");await page.locator("#save-dialog[open]").waitFor({state:"hidden"});
  assert.equal(saveRequests,0,"Opening and canceling never sends text to the account");
  assert.equal(await projectSummary.evaluate(el=>document.activeElement===el),true);
  await mkdir(".artifacts",{recursive:true});for(const width of [1440,390,320]){await page.setViewportSize({width,height:width===1440?1000:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const positions=await page.evaluate(()=>{
    const box=n=>{const r=document.querySelector(n).getBoundingClientRect();return {left:r.left,right:r.right,y:r.top+r.height/2};};
    return {send:box("#send"),voice:box("#prompt-voice"),model:box(".composer-model-face"),plus:box("#prompt-plus"),access:box(".access-picker"),toolbar:box(".composer-toolbar")};
  });
  const {send,voice,model,plus,access,toolbar}=positions;
  assert(send.left-toolbar.left<2&&toolbar.right-plus.right<2,JSON.stringify(positions));
  assert(voice.left-send.right<=5&&model.left-voice.right<=5&&plus.left>=access.right,JSON.stringify(positions));
  assert(model.right<=access.left&&voice.right<=model.left&&send.right<=voice.left,JSON.stringify(positions));
  assert([voice,model,plus,access].every(item=>Math.abs(item.y-send.y)<2),JSON.stringify(positions));
  assert(send.y>0&&send.y<page.viewportSize().height,JSON.stringify(positions));
  await page.screenshot({path:`.artifacts/composer-${width}.png`});}
  assert.equal(await page.locator("#composer-model-name").textContent(),"Paasta DeepSeek V4 Flash");
  await page.locator("#model").click();
  const picker=page.locator("dialog.pa-model-shell[open]");
  await picker.waitFor();
  const modelFace=page.locator(".composer-model-face"),modelControl=page.locator("#model");
  const ring=()=>modelFace.evaluate(n=>getComputedStyle(n).outlineStyle);
  const position=modelFace;
  await picker.locator("header button").first().click();
  await picker.waitFor({state:"detached"});
  await page.waitForFunction(()=>document.querySelector("#model")===document.activeElement);
  assert.equal(await ring(),"none","pointer return should not leave a ring");
  const pointerBox=await position.boundingBox();
  assert.equal(await page.locator(".prompt-keys").count(),0);
  assert(await page.locator("#access-description").evaluate(n=>n.getBoundingClientRect().width<=1));
  await page.screenshot({path:".artifacts/composer-pointer-return-320.png"});
  await modelControl.press("Enter");
  await picker.waitFor();
  await picker.locator("[data-panel=rates]").click();
  await picker.locator("[data-rate=input]").click();
  assert.equal(await picker.locator("[data-rate=input]").getAttribute("aria-pressed"),"true");
  assert.equal(await page.locator("dialog[open]").count(),1);
  await picker.locator("[data-panel=models]").click();
  const search=picker.locator("[data-screen=models]").getByRole("searchbox");
  await search.fill("deepseek professional");
  assert.equal(await picker.locator(".pa-model-option").count(),1);
  await page.keyboard.press("Escape");
  await picker.waitFor({state:"detached"});
  await page.waitForFunction(()=>document.querySelector("#model")===document.activeElement);
  assert.notEqual(await ring(),"none","keyboard return should show a single focus ring");
  assert.deepEqual(await position.boundingBox(),pointerBox,"keyboard focus must not shift layout");
  await page.screenshot({path:".artifacts/composer-keyboard-return-320.png"});
  await page.locator("#prompt-plus").click();
  await page.getByRole("menuitem",{name:"افزودن فایل یا تصویر"}).waitFor();
  await page.keyboard.press("Escape");
  const access=page.locator("#access-mode"),toast=page.locator("#access-toast");
  const chatBefore=await page.locator("#conversation").boundingBox();
  await access.selectOption("full");
  await toast.waitFor();
  assert.match(await toast.textContent(),/دسترسی کامل روشن شد/);
  assert.equal(await page.locator("#notice").isVisible(),false);
  assert.equal((await page.locator("#conversation").boundingBox()).height,chatBefore.height);
  assert(await toast.evaluate(node=>node.getBoundingClientRect().width<innerWidth));
  await page.screenshot({path:".artifacts/access-toast-320.png"});
  await toast.getByRole("button",{name:"بستن اعلان"}).click();
  await toast.waitFor({state:"hidden"});
  assert.equal(await access.inputValue(),"full","closing the toast must not change permission");
  await access.selectOption("review");
  await toast.waitFor();
  assert.match(await toast.textContent(),/تأیید تغییر فایل/);
  await toast.waitFor({state:"hidden",timeout:7500});
  assert.equal(await access.inputValue(),"review");
  await page.evaluate(()=>window.dispatchEvent(new Event("paastacode:account-changed")));assert.equal(await page.locator("#attachments").textContent(),"");assert.deepEqual(errors,[]);
  console.log("Composer: Enter, Shift+Enter, IME, source/image delivery, failure retention, account isolation and desktop/mobile passed.");
}finally{await browser.close();await app.close();}
