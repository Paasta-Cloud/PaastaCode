import {chooseWorkflowPhase} from "./choose-workflow-phase.mjs";
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
import {openAgents,closeAgents} from "./open-agent-page.mjs";
process.env.PAASTACODE_HOME=resolve(".artifacts/reasoning-ui-"+process.pid);
const {startServer}=await import("../src/server.mjs");
let session,serial=0;
const requests=[];
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path,options={}){
  if(path==="/session"){if(options.method==="POST"){session={id:"ses_"+(++serial),title:"گفتگوی آزمایشی",directory:process.cwd()};return session;}return session?[session]:[];}
  if(path==="/session/status")return {};
  if(path==="/permission"||path.endsWith("/message"))return [];
  if(path.endsWith("/prompt_async")){requests.push(options.body);return null;}
  return session;
}};
const base={input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300};
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"synthetic",tenantId:"synthetic"},models:[
  {...base,id:"supported",name:"Supported",context_length:131072,max_output_tokens:4096,supported_parameters:["tools","reasoning_effort"],supported_endpoints:["responses"],reasoning_efforts:["low","high"]},
  {...base,id:"chat-confirmed",name:"Explicit Chat effort",context_length:65536,supported_parameters:["tools","reasoning_effort"]},
  {...base,id:"explicit-upper",name:"Explicit upper levels",supported_parameters:["tools","reasoning_effort"],reasoning_efforts:["low","xhigh","max"]},
  {...base,id:"declared-only",name:"No verified levels",supported_parameters:["tools","reasoning"]},
  {...base,id:"unknown",name:"Unknown",context_length:8192}
]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 await mkdir(".artifacts",{recursive:true});
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:width===1440?1000:720}});
  const capture=[];page.on("request",r=>{if(new URL(r.url()).pathname==="/api/prompt")capture.push(r.postDataJSON());});
  await page.goto(app.launchUrl);await page.locator("#model option[value=supported]").waitFor({state:"attached"});
  const setPhase=async phase=>{
    await openAgents(page);const settings=page.locator("#model-settings");
    if(!await settings.evaluate(el=>el.open))await settings.locator("summary").click();
    await chooseWorkflowPhase(page,phase);
    await closeAgents(page);
  };
  await setPhase("build");
  const model=page.locator("#model"),control=page.locator("#composer-reasoning-effort"),menu=page.locator("dialog.composer-effort-dialog[open]");
  const combo=menu.locator(".pa-glide-reasoning [role=combobox]");
  const rows=menu.getByRole("option");
  const openLevels=async()=>{await combo.waitFor();if(await combo.getAttribute("aria-expanded")!=="true")await combo.press("ArrowDown");await rows.first().waitFor();};
  const closeMenu=async()=>{if(await combo.getAttribute("aria-expanded")==="true")await combo.press("Escape");await page.keyboard.press("Escape");await menu.waitFor({state:"detached"});};
  const options=async()=>{
    await openLevels();
    const expected=await menu.locator("[data-effort-value]").evaluateAll(nodes=>nodes.map(x=>[x.dataset.effortValue,x.firstChild.textContent]));
    assert.deepEqual(await rows.locator(".glide-select__name").allTextContents(),expected.map(x=>x[1]));
    return expected.map(x=>x[0]);
  };
  const pick=async value=>{const values=await options();assert(values.includes(value));const row=rows.nth(values.indexOf(value));const wasSelected=await row.getAttribute("aria-selected")==="true";await row.click();if(wasSelected)await closeMenu();else await menu.waitFor({state:"detached"});};
  const select=async value=>{
    await control.click();await menu.waitFor();
    await pick(value);
    assert(await control.evaluate(el=>el===document.activeElement));
  };
  await model.selectOption("supported");
  await control.waitFor();
  assert.equal(await page.locator(".composer-model-context").count(),0);
  assert(!await page.locator("#composer").innerText().then(x=>x.includes("131,072")));
  await page.waitForFunction(()=>!document.querySelector("#composer-reasoning-effort")?.disabled);
  await control.focus();await page.keyboard.press("Enter");await menu.waitFor();assert.deepEqual(await options(),["","low","high"]);
  await page.keyboard.press("End");await page.keyboard.press("Enter");await menu.waitFor({state:"detached"});
  assert.match(await control.getAttribute("aria-label"),/زیاد/);
  if(process.env.PAASTACODE_VISUAL)await page.screenshot({path:".artifacts/reasoning-chip-"+width+".png",animations:"disabled"});
  await control.click();await menu.waitFor();
  if(process.env.PAASTACODE_VISUAL)await page.screenshot({path:".artifacts/reasoning-chip-options-"+width+".png",animations:"disabled"});
  await page.keyboard.press("Escape");await menu.waitFor({state:"detached"});
  const layout=await page.locator(".composer-toolbar").evaluate(el=>{
    const row=el.getBoundingClientRect(),chip=el.querySelector("#composer-reasoning-effort").getBoundingClientRect(),model=el.querySelector(".composer-model-face").getBoundingClientRect();
    return {scroll:el.scrollWidth,client:el.clientWidth,chip:chip.toJSON(),row:row.toJSON(),model:model.toJSON()};
  });
  const {chip,row,model:modelRect}=layout;
  assert(chip.left>=row.left-1&&chip.right<=row.right+1&&Math.min(chip.right,modelRect.right)-Math.max(chip.left,modelRect.left)<=1,JSON.stringify({width,...layout}));
  const field=page.locator("#prompt"),send=async text=>{
    const before=capture.length;await page.waitForFunction(()=>document.querySelector("#send")?.dataset.composerAction==="send");await field.fill(text);
    const result=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/prompt"&&r.request().method()==="POST",{timeout:4500}).catch(error=>error);
    await page.locator("#farsify-composer-send button").click();
    const posted=await result;if(posted instanceof Error)throw new Error(JSON.stringify(await page.locator("#composer").evaluate(el=>({prompt:el.querySelector("#prompt").value,sling:el.querySelector("#farsify-composer-send button")?.outerHTML.slice(0,320),native:el.querySelector("#send")?.outerHTML.slice(0,280),model:el.querySelector("#model")?.value}))),{cause:posted});
    assert.equal(posted.status(),200,await posted.text());
    await page.waitForFunction(auto=>!document.querySelector("#send").disabled&&(auto||document.querySelector("#send").dataset.composerAction==="send")&&document.querySelector("#prompt").value==="",capture.at(-1)?.autoExecute===true);
    assert.equal(capture.length,before+1);
    return capture.at(-1);
  };
  assert.equal((await send("آزمون سطح بالا")).reasoningEffort,"high");
  assert.equal(requests.at(-1).variant,"paasta-effort-high");
  assert.equal(requests.at(-1).model.providerID,"paasta-responses");
  await model.selectOption("chat-confirmed");
  await control.click();await menu.waitFor();assert.deepEqual(await options(),["","low","medium","high"]);
  await pick("medium");
  assert.equal((await send("آزمون سطح متوسط چت")).reasoningEffort,"medium");
  assert.equal(requests.at(-1).variant,"paasta-effort-medium");
  assert.equal(requests.at(-1).model.providerID,"paasta");
  await model.selectOption("explicit-upper");
  await control.click();await menu.waitFor();
  assert.deepEqual(await options(),["","low","xhigh","max"]);
  await page.waitForFunction(()=>{const a=document.querySelector("#composer-reasoning-effort")?.getBoundingClientRect(),b=document.querySelector(".composer-effort-dialog[open]")?.getBoundingClientRect();return a&&b&&b.left>=7&&b.right<=innerWidth-7&&b.top>=7&&b.bottom<=innerHeight-7&&(Math.abs(a.top-b.bottom-8)<2||Math.abs(b.top-a.bottom-8)<2);},null,{timeout:3500});
  if(process.env.PAASTACODE_VISUAL)await page.screenshot({path:".artifacts/reasoning-anchored-"+width+".png",animations:"disabled"});
  await page.mouse.click(2,2);await menu.waitFor({state:"detached"});
  await select("max");
  assert.equal((await send("Test explicit maximum")).reasoningEffort,"max");
  assert.equal(requests.at(-1).variant,"paasta-effort-max");
  await model.selectOption("declared-only");
  await control.waitFor({state:"hidden"});
  assert.equal(await control.boundingBox(),null);
  assert.equal(await menu.count(),0);
  await model.selectOption("unknown");
  await control.waitFor({state:"hidden"});
  assert.equal(await control.boundingBox(),null);
  await model.selectOption("declared-only");
  assert.equal((await send("بدون سطح تأییدشده")).reasoningEffort,undefined);
  assert.equal(requests.at(-1).variant,undefined);
  await model.selectOption("supported");assert.match(await control.getAttribute("aria-label"),/زیاد/);
  await setPhase("build");await model.selectOption("supported");
  await select("");
  assert.equal((await send("پیش‌فرض مدل")).reasoningEffort,undefined);
  assert.equal(requests.at(-1).model.providerID,"paasta");
  await setPhase("auto");await model.selectOption("unknown");
  await control.waitFor({state:"hidden"});
  await model.selectOption("chat-confirmed");await control.click();await menu.waitFor();
  assert.deepEqual(await options(),["","low","medium","high"]);
  assert.equal(await menu.locator("[data-effort-value] small").count(),0);
  assert.equal(await page.locator("#execution-model").count(),0);
  await page.screenshot({path:".artifacts/single-reasoning-"+width+".png",animations:"disabled"});
  await pick("medium");
  await setPhase("build");assert.match(await control.getAttribute("aria-label"),/متوسط/);
  await setPhase("auto");assert.match(await control.getAttribute("aria-label"),/متوسط/);
  const automatic=await send("Test automatic reasoning");
  assert.equal(automatic.autoExecute,true);
  assert.equal(automatic.model,"chat-confirmed");
  assert.equal(automatic.executionModel,automatic.model);
  assert.equal(automatic.reasoningEffort,"medium");
  assert.equal(automatic.executionReasoningEffort,"medium");
  assert.equal(requests.at(-1).variant,"paasta-effort-medium");
  await page.close();
 }
 console.log("Reasoning picker PASS via actual coding composer at 320px, 390px, and 1440px.");
}finally{await browser.close();await app.close();}
