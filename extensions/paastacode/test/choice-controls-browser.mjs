
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/choice-fixture-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const app=await startServer({account:{credentials:null},runtime:{async stop(){}}});
const browser=await chromium.launch({channel:process.platform==="win32"?"msedge":undefined});
try{
  const page=await browser.newPage({viewport:{width:320,height:740}});
  await page.goto(app.launchUrl);
  await page.locator("#first-launch-skip").click();
  const imp=page.locator("#import-dialog");
  await imp.evaluate(el=>{
    el.show();
    const stage=document.createElement("fieldset");
    stage.innerHTML='<legend>نمونهٔ کنترل‌ها</legend><label class="sync-option"><input type="radio" name="fixture-mode" checked>حالت اول</label><label class="sync-option"><input type="radio" name="fixture-mode">حالت دوم</label><label class="sync-option"><input id="fixture-mixed" type="checkbox">انتخاب بخشی</label><label class="sync-option"><input id="fixture-switch" type="checkbox" role="switch">تنظیم آزمایشی</label>';
    stage.id="fixture-choices";el.append(stage);stage.querySelector("#fixture-mixed").indeterminate=true;
  });
  const actual=imp.locator("#import-rules");
  assert(await actual.evaluate(el=>el.checked&&getComputedStyle(el).appearance==="none"&&getComputedStyle(el,'::after').clipPath.startsWith("polygon")));
  await actual.press("Space");assert.equal(await actual.isChecked(),false);
  assert(await actual.evaluate(el=>getComputedStyle(el).outlineStyle==="solid"));
  await actual.press("Space");assert(await actual.isChecked());
  const radios=imp.locator("#fixture-choices").getByRole("radio");
  assert(await radios.first().evaluate(el=>{const style=getComputedStyle(el),radius=style.borderTopLeftRadius;return radius.endsWith("%")?parseFloat(radius)>=50:parseFloat(radius)*2>=el.getBoundingClientRect().width-1;}));
  await radios.first().press("ArrowDown");
  assert(!await radios.first().isChecked());assert(await radios.last().isChecked());
  assert(await radios.last().evaluate(el=>parseFloat(getComputedStyle(el,'::after').width)===7));
  const mixed=imp.locator("#fixture-mixed");
  assert(await mixed.evaluate(el=>el.indeterminate&&getComputedStyle(el,'::after').clipPath==="none"&&parseFloat(getComputedStyle(el,'::after').height)===2));
  const toggle=imp.getByRole("switch");
  assert.match(await toggle.evaluate(el=>getComputedStyle(el,'::after').transitionProperty),/scale/);
  await toggle.press("Space");assert(await toggle.isChecked());
  await page.waitForFunction(()=>getComputedStyle(document.querySelector("#fixture-switch"),"::after").insetInlineStart==="19px");
  await toggle.evaluate(el=>el.disabled=true);assert(await toggle.isDisabled());
  await mkdir(".artifacts",{recursive:true});
  for(const [name,theme] of [["dark","dark"],["light","light"]]){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    await imp.locator("#fixture-choices").screenshot({animations:"disabled",path:".artifacts/choice-controls-"+name+"-320.png"});
  }
  await page.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
  assert(await radios.last().evaluate(el=>getComputedStyle(el).forcedColorAdjust==="none"&&getComputedStyle(el,'::after').backgroundColor!=="rgba(0, 0, 0, 0)"));
  console.log("PASS: Paasta choices—native keyboard, radio exclusivity, mixed/disabled, RTL switch, dark/light and forced colors");
}finally{await browser.close();await app.close();}
