import assert from "node:assert/strict";
import {resolve} from "node:path";
import {chromium} from "playwright";
process.env.PAASTACODE_HOME=resolve(".artifacts/edit-menu-"+process.pid);
const {startServer}=await import("../src/server.mjs");
const account={origin:"http://127.0.0.1:1",credentials:{token:"fixture",aiKey:"fixture"},async context(){return{account:{id:"synthetic",tenantId:"synthetic"},coding:{mode:"payg"},features:{},models:[{id:"fixture",name:"Fixture",context_length:32000,max_output_tokens:4096,input_modalities:["text"],supported_parameters:["tools"],input_toman_per_million:100,output_toman_per_million:300}]};}};
const runtime={url:null,async start(){this.url="http://127.0.0.1:1";},async stop(){},async call(path){return path==="/session/status"?{}:[];}};
const app=await startServer({account,runtime}),browser=await chromium.launch({headless:true,channel:process.platform==="win32"?"msedge":undefined});
try{
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:width===1440?1000:570}});
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{readText:async()=>" clipboard-fixture "}}));
  await page.goto(app.launchUrl);
  const input=page.locator("#prompt"),menu=page.locator(".context-menu:popover-open"),item=name=>menu.getByRole("menuitem",{name,exact:true});
  page.setDefaultTimeout(7500);
  await input.waitFor();
  await input.pressSequentially("abc");
  await input.evaluate(n=>n.setSelectionRange(0,3));
  await input.click({button:"right",position:{x:12,y:12}});
  await menu.waitFor();
  await menu.locator(".pa-context-original").waitFor();
  assert.equal(await menu.getAttribute("data-farsify"),"pop-menu");
  assert.equal(await menu.getAttribute("dir"),"rtl");
  assert.equal(await menu.getByRole("menuitem").count(),7);
  assert.match(await menu.locator("kbd").allTextContents().then(x=>x.join(" ")),/Ctrl\+Z.*Ctrl\+V/);
  assert(await menu.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;}));
  if(process.env.PAASTACODE_VISUAL)await page.screenshot({path:".artifacts/edit-menu-"+width+".png",animations:"disabled"});
  await item("حذف").click();assert.equal(await input.inputValue(),"");
  await input.press("Shift+F10");await menu.waitFor();
  await item("واگرد").click();assert.equal(await input.inputValue(),"abc");
  await input.press("Shift+F10");await menu.waitFor();
  await item("انجام دوباره").click();assert.equal(await input.inputValue(),"");
  await input.press("Shift+F10");await menu.waitFor();
  await item("چسباندن").click();assert.equal(await input.inputValue()," clipboard-fixture ");
  await input.press("Shift+F10");await menu.waitFor();
  await page.keyboard.press("End");assert.equal(await item("انتخاب همه").evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press("Enter");
  assert.equal(await input.evaluate(n=>n.selectionEnd-n.selectionStart)," clipboard-fixture ".length);
  await input.evaluate(el=>{el.readOnly=true;});await input.press("Shift+F10");await menu.waitFor();
  assert(await item("چسباندن").isDisabled());assert(await item("واگرد").isDisabled());
  await page.keyboard.press("Escape");await menu.waitFor({state:"hidden"});
  assert(await input.evaluate(el=>el===document.activeElement));
  await page.close();
 }
 console.log("Persian edit menu via real coding workbench PASS at 320px, 390px, and 1440px.");
}finally{await browser.close();await app.close();}
