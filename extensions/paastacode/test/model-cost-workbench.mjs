import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/focused-cost-browser-"+process.pid);
const {startServer}=await import("../src/server.mjs");
let promptCalls=0;
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path){if(path.includes("prompt"))promptCalls++;return [];}};
const account={origin:"https://example.test",credentials:{token:"fixture",aiKey:"fixture"},async context(){return {account:{id:"synthetic",tenantId:"synthetic"},models:[{id:"professional",name:"Paasta DeepSeek V4 Flash",input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300},{id:"economy",name:"GLM-5.3-Flash",input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:10,output_toman_per_million:30},...Array.from({length:26},(_,i)=>({id:"local-"+i,name:"Fixture Model "+i,input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:30+i,output_toman_per_million:90+i}))]};}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 await mkdir(".artifacts",{recursive:true});
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:width===1440?1000:720}});
  const glass=process.env.PAASTACODE_TEST_GLASS==="1";
  if(glass)await page.addInitScript(()=>localStorage.setItem("paastacode-appearance",JSON.stringify({glass:"liquid"})));
  const suspicious=[];page.on("request",r=>{if(r.postData()?.includes("fixture-pricing-sentinel"))suspicious.push(r.url());});
  await page.goto(app.launchUrl);await page.locator("#model option[value=professional]").waitFor({state:"attached"});
  const prompt=page.locator("#prompt"),model=page.locator("#model");
  const sentinel="fixture-pricing-sentinel این متن فقط در همین دستگاه برای برآورد استفاده می‌شود.";
  await prompt.fill(sentinel);
  const chooser=page.locator("dialog.pa-model-shell[open]");
  const priorModel=await model.inputValue();
  await model.click();await chooser.waitFor();
  const liveTabs=chooser.locator(".pa-model-original-tabs");await liveTabs.waitFor();
  if(glass){
   const search=chooser.locator('[data-screen=models] .pa-search');
   const field=search.locator("input");
   await field.focus();
   const fit=await search.evaluate(shell=>{
    const css=getComputedStyle(shell),input=shell.querySelector("input"),r=shell.getBoundingClientRect();
    const modal=shell.closest("dialog").getBoundingClientRect(),field=getComputedStyle(input);
    return {space:r.left-modal.left,height:r.height,fill:field.backgroundColor,
     inset:parseFloat(css.paddingInlineEnd),fit:shell.scrollWidth<=shell.clientWidth};
   });
   assert(fit.height>=42&&fit.inset>=7&&fit.space>=11&&fit.fit,JSON.stringify(fit));
   assert.equal(fit.fill,"rgba(0, 0, 0, 0)");
   await page.screenshot({path:".artifacts/model-search-glass-"+width+".png",animations:"disabled"});
  }
  await liveTabs.locator("[data-panel=estimate]").click();
  if(glass){
   const dialog=chooser.locator('[data-screen=estimate]');
   const geometry=await dialog.evaluate(screen=>{
    const model=screen.querySelector(".pa-estimate-model"),start=screen.querySelector(".pa-model-cost-beginner"),
     price=screen.querySelector(".pa-model-cost-primary"),note=screen.querySelector(".pa-model-cost-quiet"),
     details=screen.querySelector(".pa-model-cost-manual");
    const box=node=>node.getBoundingClientRect();
    const labels=[...start.querySelectorAll("label")].map(box),r=box(price),b=box(start),n=box(note);
    return {beforeFields:b.top-box(model).bottom,beforeResult:r.top-b.bottom,afterResult:n.top-r.bottom,
     beforeDetails:box(details).top-n.bottom,rows:Math.abs(labels[0].top-labels[1].top),
     fill:getComputedStyle(start.parentElement).backgroundColor};
   });
   assert(geometry.beforeFields>=12&&geometry.beforeResult>=10&&geometry.afterResult>=10&&geometry.beforeDetails>=10,
    JSON.stringify(geometry));
   assert.equal(geometry.fill,"rgba(0, 0, 0, 0)");
   assert.equal(geometry.rows>0,width<480);
   await page.screenshot({path:".artifacts/model-estimate-glass-"+width+".png",animations:"disabled"});
  }
  const estimate=chooser.locator("[data-screen=estimate]");
  await estimate.getByRole("button",{name:"کل پروژه",exact:true}).click();
  const project=estimate.locator("#project-estimate");
  await project.locator(".estimate-body>section>strong").waitFor();
  assert.equal(await project.locator("textarea").inputValue(),sentinel);
  assert.match(await project.locator(".estimate-body>section>strong").innerText(),/تومان/);
  assert.equal(await page.locator("dialog[open]").count(),1);
  await liveTabs.locator("[data-panel=rates]").click();
  await chooser.locator('[data-screen=rates] [data-model-id="professional"]').click();
  assert.equal(await estimate.getByRole("textbox",{name:"متن درخواست"}).inputValue(),sentinel);
  assert(await estimate.locator(".pa-model-cost-fields").isHidden());
  assert.match(await estimate.locator("[data-cost-value=total]").innerText(),/تومان/);
  await chooser.evaluate(async el=>{await Promise.all(el.querySelector("[data-screen=estimate]").getAnimations().map(anim=>anim.finished.catch(()=>{})));});
  const shellFit=await chooser.evaluate(el=>[el.scrollWidth,el.clientWidth]);
  assert(shellFit[0]<=shellFit[1]+1,"estimate overflow at "+width+": "+shellFit);
  assert.equal(await page.locator("dialog[open]").count(),1);
  await estimate.getByRole("button",{name:"بازگشت به تعرفه‌ها"}).click();
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset.modelId),"professional");
  await page.keyboard.press("Escape");await chooser.waitFor({state:"detached"});
  assert.equal(await model.inputValue(),priorModel);
  assert.equal(await prompt.inputValue(),sentinel);
  assert.equal(promptCalls,0);assert.deepEqual(suspicious,[]);
  await page.close();
 }
 console.log("Local price previews remain private within one app dialog at 320, 390 and 1440.");
}finally{await browser.close();await app.close();}
