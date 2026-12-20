import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
const {chromium}=createRequire(import.meta.url)("playwright");
const js=await readFile(new URL("../web/model-cost.js",import.meta.url));
const css=await readFile(new URL("../web/model-cost.css",import.meta.url));
const browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [1440,320]){
  const page=await browser.newPage({viewport:{width,height:700},reducedMotion:"reduce"});
  await page.route("https://unit-paasta.invalid/**",route=>{
    const url=new URL(route.request().url());
    if(url.pathname==="/")return route.fulfill({contentType:"text/html; charset=utf-8",body:'<!doctype html><html dir="rtl" lang="fa"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/model-cost.css"><select id="models"><option value="paid" data-input="125" data-output="500">Paid</option><option value="unknown" data-input="0">Unknown</option><option value="free" data-input="0" data-output="0">Free</option></select><script type="module">import {modelCost} from "/model-cost.js"; const c=modelCost(); const m=document.getElementById("models"); m.onchange=()=>c.update(m.selectedOptions[0]); document.body.append(c.element);m.onchange(); window.getCostScenario=c.getScenario;</script>'});
    if(url.pathname==="/model-cost.js")return route.fulfill({contentType:"text/javascript; charset=utf-8",body:js});
    if(url.pathname==="/model-cost.css")return route.fulfill({contentType:"text/css; charset=utf-8",body:css});
    return route.abort();
  });
  await page.goto("https://unit-paasta.invalid/");
  const cost=page.locator(".pa-model-cost");await cost.waitFor();
  assert.equal(await page.evaluate(()=>window.getCostScenario()),null);
  const text=cost.locator("textarea");await text.fill("سلام، هزینهٔ API را حساب کن. const limit = 100;");
  await cost.locator(".pa-model-cost-beginner select").selectOption("short");
  const scenario=await page.evaluate(()=>window.getCostScenario());
  assert(scenario.inputTokens>10);assert.equal(scenario.outputTokens,180);
  assert(await cost.locator(".pa-model-cost-formula").isHidden());
  assert.match(await cost.locator(".pa-model-cost-example").innerText(),/کپشن.*تومان/);
  if(process.env.PAASTACODE_COST_SHOTS)await page.screenshot({path:".artifacts/model-cost-"+width+".png",fullPage:true});
  await cost.locator(".pa-model-cost-manual summary").click();
  assert.match(await cost.locator(".pa-model-cost-formula").innerText(),/×.*÷/s);
  await page.locator("[data-cost-count=input]").fill("1000000");
  await page.locator("[data-cost-count=output]").fill("500000");
  await page.locator("[data-cost-count=runs]").fill("3");
  assert.deepEqual(await page.evaluate(()=>window.getCostScenario()),{inputTokens:1000000,outputTokens:500000,runs:3});
  const total=page.locator("[data-cost-value=total]");
  assert.match(await total.textContent(),/1,125/);
  await page.locator("#models").selectOption("unknown");assert.match(await total.textContent(),/نامشخص/);
  await page.locator("#models").selectOption("free");assert.match(await total.textContent(),/^0 تومان$/);
  await page.locator("[data-cost-count=runs]").fill("");assert.equal(await page.evaluate(()=>window.getCostScenario()),null);
  assert(await cost.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.close();
 }
 console.log("Model cost browser PASS at 320px and desktop; pricing stays local.");
}finally{await browser.close();}
